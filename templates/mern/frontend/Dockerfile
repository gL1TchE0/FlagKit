# FlagKit MERN frontend (Vite dev server). Built from ./workspace/mern/frontend.
# BUILD CONTEXT = REPO ROOT (needs shared/flags.schema.json for offline defaults).
FROM node:20-alpine
WORKDIR /app

COPY shared ./shared
COPY workspace/mern/frontend/package.json workspace/mern/frontend/package-lock.json ./workspace/mern/frontend/
RUN cd workspace/mern/frontend && npm ci
COPY workspace/mern/frontend ./workspace/mern/frontend

WORKDIR /app/workspace/mern/frontend
# No repo-root .env inside the image; the key comes from the config volume.
ENV FLAGKIT_ENV_DIR=/app/workspace/mern/frontend
EXPOSE 5173
CMD ["sh", "docker-entrypoint.sh"]
