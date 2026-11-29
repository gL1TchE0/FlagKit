# syntax=docker/dockerfile:1
# FlagKit Go backend. Build context = the project folder (workspace/<project>).
FROM golang:1.24 AS build
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY backend/ ./
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -o /flagkit-go .

FROM alpine:3.20
WORKDIR /app
COPY flags.schema.json ./
COPY --from=build /flagkit-go /usr/local/bin/flagkit-go
ENV FLAGKIT_SCHEMA_PATH=/app/flags.schema.json
EXPOSE 4000
CMD ["flagkit-go"]
