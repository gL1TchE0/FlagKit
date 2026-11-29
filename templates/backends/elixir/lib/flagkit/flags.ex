defmodule FlagKit.Flags do
  @moduledoc """
  FlagKit helpers for Elixir: Flagsmith local evaluation + webhook -> SSE.

  The official `flagsmith_engine` SDK evaluates flags locally from an
  environment document (`Flagsmith.Client.get_environment_flags(env)`).
  This GenServer fetches that document with the server-side key
  (`Flagsmith.Client.get_environment/1`) on start, every 30s, and on every
  webhook, so updates are pushed immediately. The key is read from the shared
  env file and picked up (or switched) as soon as bootstrap writes it. Until
  the first fetch, flags fall back to flags.schema.json defaults.
  """
  use GenServer
  require Logger

  # ---- config ------------------------------------------------------------------
  @doc "process env first, then the project/shared env file (re-read every call)"
  def config(key, default \\ "") do
    case System.get_env(key) do
      value when is_binary(value) and value != "" ->
        value

      _ ->
        [System.get_env("FLAGKIT_ENV_FILE"), ".env", "../.env"]
        |> Enum.reject(&is_nil/1)
        |> Enum.find_value(default, fn path ->
          with {:ok, text} <- File.read(path) do
            text
            |> String.split("\n")
            |> Enum.find_value(fn line ->
              case String.split(line, "=", parts: 2) do
                [name, value] -> if String.trim(name) == key, do: value |> String.trim() |> String.trim("\"")
                _ -> nil
              end
            end)
          else
            _ -> nil
          end
        end)
    end
  end

  def schema, do: :persistent_term.get({__MODULE__, :schema})

  defp load_schema do
    [System.get_env("FLAGKIT_SCHEMA_PATH"), "flags.schema.json", "../flags.schema.json"]
    |> Enum.reject(&is_nil/1)
    |> Enum.find_value(%{}, fn path ->
      with {:ok, text} <- File.read(path), {:ok, schema} <- Jason.decode(text), do: schema, else: (_ -> nil)
    end)
  end

  # ---- public API ----------------------------------------------------------------
  def start_link(_), do: GenServer.start_link(__MODULE__, nil, name: __MODULE__)
  def refresh, do: GenServer.call(__MODULE__, :refresh, 10_000)
  def status, do: GenServer.call(__MODULE__, :status)

  @doc "%{source, evaluatedAt, flags}"
  def evaluate do
    defaults =
      Map.new(schema(), fn {name, d} -> {name, %{"enabled" => d["defaultEnabled"], "value" => d["defaultValue"]}} end)

    {source, flags} =
      case GenServer.call(__MODULE__, :environment) do
        nil ->
          {"offline_fallback", defaults}

        env ->
          case Flagsmith.Client.get_environment_flags(env) do
            {:ok, %{flags: evaluated}} ->
              {"local_cache",
               Enum.reduce(Map.values(evaluated), defaults, fn f, acc ->
                 Map.put(acc, f.feature_name, %{"enabled" => f.enabled, "value" => coerce(schema()[f.feature_name], f.value)})
               end)}

            _ ->
              {"offline_fallback", defaults}
          end
      end

    %{"source" => source, "evaluatedAt" => System.system_time(:millisecond), "flags" => flags}
  end

  @doc "Flagsmith value -> schema type (JSON strings parsed, numbers cast)"
  def coerce(%{"type" => "boolean"}, _), do: nil
  def coerce(%{"defaultValue" => default}, raw) when raw in [nil, ""], do: default

  def coerce(%{"type" => "json", "defaultValue" => default}, raw) when is_binary(raw) do
    case Jason.decode(raw) do
      {:ok, value} -> value
      _ -> default
    end
  end

  def coerce(%{"type" => "number", "defaultValue" => default}, raw) do
    case raw do
      n when is_number(n) -> n
      s -> (Integer.parse(to_string(s)) |> num()) || (Float.parse(to_string(s)) |> num()) || default
    end
  end

  def coerce(%{"type" => "string"}, raw), do: to_string(raw)
  def coerce(_, raw), do: raw

  defp num({n, ""}), do: n
  defp num(_), do: nil

  # ---- SSE ---------------------------------------------------------------------
  def frame(trigger, changed_flag \\ nil, server_timestamp \\ nil) do
    ev = evaluate()

    payload = %{
      "source" => "live_sse",
      "evaluationSource" => ev["source"],
      "trigger" => trigger,
      "changedFlag" => changed_flag,
      "serverTimestamp" => server_timestamp || System.system_time(:millisecond),
      "flags" => ev["flags"]
    }

    "event: flag_update\ndata: #{Jason.encode!(payload)}\n\n"
  end

  def broadcast(frame) do
    Registry.dispatch(FlagKit.Hub, :sse, fn entries -> for {pid, _} <- entries, do: send(pid, {:flag_update, frame}) end)
    Registry.count_match(FlagKit.Hub, :sse, :_)
  end

  @doc "Verifies Flagsmith's X-Flagsmith-Signature (hex HMAC-SHA256) if a secret is set."
  def signature_valid?(body, received) do
    case config("FLAGSMITH_WEBHOOK_SECRET") do
      "" ->
        true

      secret ->
        expected = :crypto.mac(:hmac, :sha256, secret, body) |> Base.encode16(case: :lower)
        is_binary(received) and Plug.Crypto.secure_compare(expected, received)
    end
  end

  def changed_flag_name(body) do
    with {:ok, %{"data" => data}} when is_map(data) <- Jason.decode(body) do
      get_in(data, ["new_state", "feature", "name"]) || get_in(data, ["previous_state", "feature", "name"])
    else
      _ -> nil
    end
  end

  # ---- GenServer ---------------------------------------------------------------
  @impl true
  def init(_) do
    :persistent_term.put({__MODULE__, :schema}, load_schema())
    send(self(), :tick)
    {:ok, %{key: nil, env: nil, connected: false, loaded_at: nil, tick: 0}}
  end

  # Watches the env file: picks up (or switches) the server key, refreshes
  # every 30s, and retries quickly while Flagsmith is down.
  @impl true
  def handle_info(:tick, state) do
    key = config("FLAGSMITH_SERVER_KEY")

    state =
      cond do
        key != "" and key != state.key ->
          Logger.info("[flagkit] Local evaluation client -> #{api_url()}")
          do_refresh(%{state | key: key, env: nil, connected: false, loaded_at: nil})

        state.key != nil and (not state.connected or rem(state.tick, 10) == 0) ->
          do_refresh(state)

        true ->
          state
      end

    Process.send_after(self(), :tick, 3_000)
    {:noreply, %{state | tick: state.tick + 1}}
  end

  @impl true
  def handle_call(:refresh, _from, state) do
    state = do_refresh(state)
    {:reply, state.connected, state}
  end

  def handle_call(:environment, _from, state), do: {:reply, state.env, state}

  def handle_call(:status, _from, state),
    do: {:reply, %{connected: state.connected, loaded_at: state.loaded_at}, state}

  defp api_url, do: config("FLAGSMITH_API_URL", "http://localhost:8000/api/v1/")

  defp do_refresh(%{key: nil} = state), do: state

  defp do_refresh(state) do
    client = Flagsmith.Client.new(environment_key: state.key, api_url: api_url(), enable_local_evaluation: false)

    result =
      try do
        Flagsmith.Client.get_environment(client)
      rescue
        e -> {:error, e}
      end

    case result do
      {:ok, env} ->
        unless state.connected, do: Logger.info("[flagkit] Flagsmith connected: environment cached in RAM")
        %{state | env: env, connected: true, loaded_at: DateTime.utc_now() |> DateTime.to_iso8601()}

      _error ->
        if state.connected, do: Logger.warning("[flagkit] Flagsmith unreachable; keeping the cached environment")
        %{state | connected: false}
    end
  end
end
