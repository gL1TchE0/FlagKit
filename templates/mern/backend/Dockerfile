# FlagKit MERN backend.
# Build context is the project folder inside workspace/ (e.g. workspace/<project-name>).
FROM node:20-alpine
WORKDIR /app

COPY flags.schema.json ./
COPY backend/package.json backend/package-lock.json ./backend/
RUN cd backend && npm ci --omit=dev
COPY backend ./backend

WORKDIR /app/backend
ENV NODE_ENV=production
ENV FLAGKIT_SCHEMA_PATH=/app/flags.schema.json
EXPOSE 4000
# server.js is the Minimal or Showcase entry, activated by start.sh
CMD ["node", "server.js"]
