# syntax=docker/dockerfile:1
# FlagKit Rust (Axum). Built from ./workspace/rust (start.sh copies it there).
# BUILD CONTEXT = REPO ROOT (the runtime image needs shared/flags.schema.json).

FROM rust:1-bookworm AS build
WORKDIR /app/workspace/rust
COPY workspace/rust ./
# Cache mounts keep crates + incremental builds between `docker compose up --build`s.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/app/workspace/rust/target \
    cargo build --release && cp target/release/flagkit-rust /usr/local/bin/flagkit-rust

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY shared ./shared
COPY --from=build /usr/local/bin/flagkit-rust /usr/local/bin/flagkit-rust
# Same relative layout as the repo, so ../../shared and ../../.env resolve.
WORKDIR /app/workspace/rust
EXPOSE 4000
CMD ["flagkit-rust"]
