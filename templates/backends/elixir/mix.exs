defmodule FlagKit.MixProject do
  use Mix.Project

  def project do
    [
      app: :flagkit,
      version: "0.1.0",
      elixir: "~> 1.17",
      start_permanent: Mix.env() == :prod,
      deps: deps()
    ]
  end

  def application do
    [extra_applications: [:logger, :crypto], mod: {FlagKit.Application, []}]
  end

  defp deps do
    [
      {:flagsmith_engine, "~> 2.7"},
      {:bandit, "~> 1.5"},
      {:plug, "~> 1.16"},
      {:jason, "~> 1.4"}
    ]
  end
end
