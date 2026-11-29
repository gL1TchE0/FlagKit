# FlagKit PHP backend. Build context = the project folder.
FROM composer:2 AS deps
WORKDIR /app
COPY backend/composer.json backend/composer.lock ./
RUN composer install --no-dev --no-interaction --prefer-dist --optimize-autoloader

FROM php:8.3-cli
WORKDIR /app
COPY --from=deps /app/vendor ./vendor
COPY flags.schema.json ./
COPY backend/ ./
# Built-in server with several workers: each open SSE stream occupies one.
ENV PHP_CLI_SERVER_WORKERS=16 FLAGKIT_SCHEMA_PATH=/app/flags.schema.json FLAGKIT_STATE_DIR=/tmp/flagkit
EXPOSE 4000
CMD ["php", "-S", "0.0.0.0:4000", "index.php"]
