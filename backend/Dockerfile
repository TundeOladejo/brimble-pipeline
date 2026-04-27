# ── deps: install & compile native addons on Debian (matches runtime) ────────
FROM node:22-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json* ./
RUN npm ci

# ── builder: compile TypeScript ───────────────────────────────────────────────
FROM node:22-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ── runtime ───────────────────────────────────────────────────────────────────
# Debian slim — required so that mise (downloaded by Railpack at build time)
# can execute. mise only ships glibc Linux binaries.
FROM node:22-slim AS runtime

RUN apt-get update && apt-get install -y --no-install-recommends \
    git \
    curl \
    ca-certificates \
    wget \
    gnupg \
    lsb-release \
    && rm -rf /var/lib/apt/lists/*

# Install Docker CLI from Docker's official apt repo (not the stale distro package).
# This gives us a modern client that speaks API >= 1.44.
RUN install -m 0755 -d /etc/apt/keyrings \
    && curl -fsSL https://download.docker.com/linux/debian/gpg \
       | gpg --dearmor -o /etc/apt/keyrings/docker.gpg \
    && chmod a+r /etc/apt/keyrings/docker.gpg \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
       https://download.docker.com/linux/debian $(lsb_release -cs) stable" \
       > /etc/apt/sources.list.d/docker.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends docker-ce-cli \
    && rm -rf /var/lib/apt/lists/* \
    && docker --version

# Install railpack (musl build is statically linked — runs fine on Debian)
RUN RAILPACK_VERSION=$(curl -fsSL https://api.github.com/repos/railwayapp/railpack/releases/latest \
      | grep '"tag_name"' | head -1 | sed 's/.*"tag_name": *"\([^"]*\)".*/\1/') \
    && echo "Installing railpack ${RAILPACK_VERSION}" \
    && curl -fsSL \
       "https://github.com/railwayapp/railpack/releases/download/${RAILPACK_VERSION}/railpack-${RAILPACK_VERSION}-x86_64-unknown-linux-musl.tar.gz" \
       -o /tmp/railpack.tar.gz \
    && tar -xzf /tmp/railpack.tar.gz -C /usr/local/bin \
    && chmod +x /usr/local/bin/railpack \
    && rm /tmp/railpack.tar.gz \
    && railpack --version

WORKDIR /app

# node_modules compiled on Debian slim — matches this runtime exactly
COPY --from=deps /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY package.json ./

ENV NODE_ENV=production
ENV PORT=3001

EXPOSE 3001

CMD ["node", "dist/index.js"]
