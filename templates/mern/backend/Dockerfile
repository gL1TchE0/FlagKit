# FlagKit MERN backend. Built from ./workspace/mern/backend (start.sh copies it there).
# BUILD CONTEXT = REPO ROOT, so the image can include shared/flags.schema.json.
# Paths mirror the repo so ../../../shared resolves the same in and out of Docker.
FROM node:20-alpine
WORKDIR /app

COPY shared ./shared
COPY workspace/mern/backend/package.json workspace/mern/backend/package-lock.json ./workspace/mern/backend/
RUN cd workspace/mern/backend && npm ci --omit=dev
COPY workspace/mern/backend ./workspace/mern/backend

WORKDIR /app/workspace/mern/backend
ENV NODE_ENV=production
EXPOSE 4000
# server.js is the Minimal or Showcase entry, activated by start.sh
CMD ["node", "server.js"]
