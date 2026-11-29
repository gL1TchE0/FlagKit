defmodule FlagKit.Router do
  @moduledoc """
  FlagKit Elixir backend (Plug + Bandit). Same API as every FlagKit backend:

      GET  /api/health              Flagsmith connection status
      GET  /api/flags               server-side local evaluation snapshot
      GET  /api/flags/stream        SSE: pushes `flag_update` on every change
      POST /api/flagsmith/webhook   Flagsmith webhook -> refresh cache -> SSE
      POST /api/launch              Mission Control only: ignition, guarded by `launch_enabled`
      GET  /api/launches            Mission Control only: mission log (in-memory)

  The Mission Control routes respond when the project's flags.schema.json
  contains `launch_enabled` (Full Showcase template).
  """
  use Plug.Router
  alias FlagKit.Flags

  plug(:cors)
  plug(:match)
  plug(:dispatch)

  defp json(conn, status, body) do
    conn |> put_resp_content_type("application/json") |> send_resp(status, Jason.encode!(body))
  end

  defp showcase?, do: Map.has_key?(Flags.schema(), "launch_enabled")

  # Allows the React (:5173) and Next.js (:3000) dev servers.
  defp cors(conn, _opts) do
    origins = Flags.config("CORS_ORIGIN", "http://localhost:5173,http://localhost:3000") |> String.split(",") |> Enum.map(&String.trim/1)

    conn =
      case get_req_header(conn, "origin") do
        [origin] ->
          if origin in origins do
            conn
            |> put_resp_header("access-control-allow-origin", origin)
            |> put_resp_header("access-control-allow-headers", "content-type")
            |> put_resp_header("access-control-allow-methods", "GET, POST, OPTIONS")
          else
            conn
          end

        _ ->
          conn
      end

    if conn.method == "OPTIONS", do: conn |> send_resp(204, "") |> halt(), else: conn
  end

  # Reusable route guard: {:ok, flags} or {:denied, conn} after answering 403.
  defp require_flag(conn, name) do
    flags = Flags.evaluate()["flags"]

    if get_in(flags, [name, "enabled"]) == true,
      do: {:ok, flags},
      else: {:denied, json(conn, 403, %{error: "Feature disabled", flag: name})}
  end

  get "/api/health" do
    status = Flags.status()
    json(conn, 200, %{status: "ok", flagsmithConnected: status.connected, cacheLoadedAt: status.loaded_at})
  end

  get "/api/flags" do
    json(conn, 200, Flags.evaluate())
  end

  get "/api/flags/stream" do
    {:ok, _} = Registry.register(FlagKit.Hub, :sse, nil)

    conn =
      conn
      |> put_resp_header("content-type", "text/event-stream")
      |> put_resp_header("cache-control", "no-cache")
      |> send_chunked(200)

    {:ok, conn} = chunk(conn, "retry: 3000\n\n" <> Flags.frame("connect"))
    stream_loop(conn)
  end

  post "/api/flagsmith/webhook" do
    received_at = System.system_time(:millisecond)
    {:ok, body, conn} = read_body(conn)

    if Flags.signature_valid?(body, List.first(get_req_header(conn, "x-flagsmith-signature"))) do
      changed = Flags.changed_flag_name(body)
      refreshed = Flags.refresh()
      clients = Flags.broadcast(Flags.frame("webhook", changed, received_at))
      IO.puts("[webhook] #{changed}: refreshed=#{refreshed}, pushed to #{clients} client(s)")
      json(conn, 200, %{ok: true, refreshed: refreshed, changedFlag: changed, clients: clients})
    else
      json(conn, 401, %{error: "Invalid webhook signature"})
    end
  end

  # ---- Mission Control (Full Showcase) ------------------------------------------
  get "/api/launches" do
    if showcase?(), do: json(conn, 200, Agent.get(FlagKit.Launches, &Enum.take(&1, 10))), else: json(conn, 404, %{error: "Not found"})
  end

  # Ignition at T-0: the go/no-go is re-checked here by server-side local evaluation.
  post "/api/launch" do
    with true <- showcase?(), {:ok, flags} <- require_flag(conn, "launch_enabled") do
      {:ok, body, conn} = read_body(conn)
      params = case Jason.decode(body) do
        {:ok, %{} = p} -> p
        _ -> %{}
      end

      mission = params |> Map.get("mission", "") |> to_string() |> String.trim() |> String.slice(0, 60)

      record =
        Agent.get_and_update(FlagKit.Launches, fn launches ->
          r = %{
            id: length(launches) + 1,
            mission: if(mission == "", do: "Hello Flagsmith", else: mission),
            # countdown_seconds OFF = instant launch
            countdownSeconds:
              if(get_in(flags, ["countdown_seconds", "enabled"]), do: get_in(flags, ["countdown_seconds", "value"]), else: 0),
            role: if(params["role"] == "crew", do: "crew", else: "visitor"),
            createdAt: System.system_time(:millisecond)
          }

          {r, [r | launches]}
        end)

      json(conn, 201, record)
    else
      false -> json(conn, 404, %{error: "Not found"})
      {:denied, conn} -> conn
    end
  end

  match _ do
    json(conn, 404, %{error: "Not found"})
  end

  # Each SSE connection is its own process: wait for broadcasts, ping every 20s.
  defp stream_loop(conn) do
    message =
      receive do
        {:flag_update, frame} -> frame
      after
        20_000 -> ": ping\n\n"
      end

    case chunk(conn, message) do
      {:ok, conn} -> stream_loop(conn)
      {:error, _closed} -> conn
    end
  end
end
