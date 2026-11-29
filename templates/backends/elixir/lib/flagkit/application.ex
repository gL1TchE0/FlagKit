defmodule FlagKit.Application do
  @moduledoc false
  use Application

  def start(_type, _args) do
    children = [
      # SSE subscribers register here; broadcasts are dispatched to every process.
      {Registry, keys: :duplicate, name: FlagKit.Hub},
      FlagKit.Flags,
      # Mission log (Full Showcase), newest first.
      %{id: FlagKit.Launches, start: {Agent, :start_link, [fn -> [] end, [name: FlagKit.Launches]]}},
      {Bandit, plug: FlagKit.Router, port: 4000, ip: {0, 0, 0, 0}}
    ]

    IO.puts("[http] FlagKit Elixir listening on http://localhost:4000")
    Supervisor.start_link(children, strategy: :one_for_one, name: FlagKit.Supervisor)
  end
end
