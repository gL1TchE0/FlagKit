# FlagKit one-shot bootstrap seeder. Zero npm dependencies (Node 20 fetch).
# BUILD CONTEXT = REPO ROOT: reuses cli/lib and shared/flags.schema.json.
FROM node:20-alpine
WORKDIR /app
COPY shared ./shared
COPY cli/lib ./cli/lib
COPY bootstrap ./bootstrap
CMD ["node", "bootstrap/seed.js"]
