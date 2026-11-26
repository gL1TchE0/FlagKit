# FlagKit backend (Express + Flagsmith local evaluation + SSE).
# BUILD CONTEXT = REPO ROOT (reads shared/flags.schema.json):
#   build: { context: ., dockerfile: backend/Dockerfile }
FROM node:20-alpine
WORKDIR /app

COPY shared ./shared
COPY backend/package.json backend/package-lock.json ./backend/
RUN cd backend && npm ci --omit=dev
COPY backend ./backend

WORKDIR /app/backend
ENV NODE_ENV=production
EXPOSE 4000
CMD ["node", "server.js"]
