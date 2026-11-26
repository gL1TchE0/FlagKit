# FlagKit MERN frontend (Vite dev server with HMR).
#
# BUILD CONTEXT MUST BE THE REPO ROOT, because the app imports the locked
# contract from ../shared/flags.schema.json for its offline fallback:
#
#   frontend:
#     build: { context: ., dockerfile: frontend/Dockerfile }
#
# Ignore rules live in frontend/Dockerfile.dockerignore (BuildKit picks it up
# automatically), so host node_modules never leak into the image.
FROM node:20-alpine

WORKDIR /app

# Shared flag contract (read by Vite via the @shared alias)
COPY shared ./shared

# Install deps first for better layer caching
COPY frontend/package.json frontend/package-lock.json ./frontend/
RUN cd frontend && npm ci

COPY frontend ./frontend
WORKDIR /app/frontend

ENV VITE_API_URL=http://localhost:4000
EXPOSE 5173

CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--port", "5173"]
