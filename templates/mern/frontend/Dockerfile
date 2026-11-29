# FlagKit MERN frontend (Vite dev server).
# Build context is the project folder inside workspace/ (e.g. workspace/<project-name>).
FROM node:20-alpine
WORKDIR /app

COPY flags.schema.json ./
COPY frontend/package.json frontend/package-lock.json ./frontend/
RUN cd frontend && npm ci
COPY frontend ./frontend

WORKDIR /app/frontend
ENV FLAGKIT_ENV_DIR=/app/frontend
EXPOSE 5173
CMD ["sh", "docker-entrypoint.sh"]
