# FlagKit Elixir backend (Plug + Bandit). Build context = the project folder.
FROM elixir:1.17-slim
WORKDIR /app
# The slim image ships without CA certificates (needed to download Hex packages).
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
RUN mix local.hex --force && mix local.rebar --force
ENV MIX_ENV=prod
COPY backend/mix.exs backend/mix.lock ./
RUN mix deps.get --only prod && mix deps.compile
COPY flags.schema.json ./
COPY backend/lib ./lib
RUN mix compile
ENV FLAGKIT_SCHEMA_PATH=/app/flags.schema.json
EXPOSE 4000
CMD ["mix", "run", "--no-halt"]
