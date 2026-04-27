FROM node:22-alpine AS deps
WORKDIR /app
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json* ./
RUN npm ci

FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ── Runtime ──────────────────────────────────────────────────────────────────
FROM node:22-alpine AS runtime

# Docker CLI + git for pipeline operations
# curl + bash for railpack installer
RUN apk add --no-cache docker-cli curl bash git python3 make g++

# Install railpack
RUN curl -fsSL https://railpack.io/install.sh | bash

WORKDIR /app

# Copy node_modules from deps stage (native addon already compiled for linux/x64)
COPY --from=deps /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY package.json ./

ENV NODE_ENV=production
ENV PORT=3001

EXPOSE 3001

CMD ["node", "dist/index.js"]
