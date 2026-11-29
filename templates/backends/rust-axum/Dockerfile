# syntax=docker/dockerfile:1
# FlagKit Rust (Axum) backend.
# Build context = the project folder (workspace/<project>), so the runtime
# image can include the project's flags.schema.json.

FROM rust:1-bookworm AS build
WORKDIR /src
COPY backend/ ./
# Cache mounts keep crates + incremental builds between `docker compose up --build`s.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    cargo build --release && cp target/release/flagkit-rust /usr/local/bin/flagkit-rust

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY flags.schema.json ./
COPY --from=build /usr/local/bin/flagkit-rust /usr/local/bin/flagkit-rust
ENV FLAGKIT_SCHEMA_PATH=/app/flags.schema.json
EXPOSE 4000
CMD ["flagkit-rust"]
