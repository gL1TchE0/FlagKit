# FlagKit Ruby backend (Sinatra on Puma). Build context = the project folder.
# Native gems (Puma) compile in the full image; the runtime image stays slim.
FROM ruby:3.3 AS build
WORKDIR /app
COPY backend/Gemfile backend/Gemfile.lock ./
RUN bundle config set without "development test" && bundle install --jobs 4

FROM ruby:3.3-slim
WORKDIR /app
COPY --from=build /usr/local/bundle /usr/local/bundle
COPY flags.schema.json ./
COPY backend/ ./
ENV RACK_ENV=production FLAGKIT_SCHEMA_PATH=/app/flags.schema.json
EXPOSE 4000
# Threads: each open SSE stream holds one, so allow plenty.
CMD ["bundle", "exec", "puma", "-p", "4000", "-t", "4:32", "config.ru"]
