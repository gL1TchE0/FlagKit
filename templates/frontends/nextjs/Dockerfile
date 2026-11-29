# FlagKit Next.js frontend (dev server on :3000).
# Build context = the project folder (workspace/<project>), so the image
# includes the project's flags.schema.json for offline defaults.
FROM node:20-alpine
WORKDIR /app

COPY flags.schema.json ./
COPY frontend/package.json frontend/package-lock.json ./frontend/
RUN cd frontend && npm ci
COPY frontend ./frontend

WORKDIR /app/frontend
ENV NEXT_TELEMETRY_DISABLED=1
ENV FLAGKIT_SCHEMA_PATH=/app/flags.schema.json
EXPOSE 3000
CMD ["sh", "docker-entrypoint.sh"]
