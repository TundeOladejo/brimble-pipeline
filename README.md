# Brimble Pipeline

A one-page deployment pipeline: submit a Git URL, watch Railpack build it into a container image, see it go live behind Caddy — all with streaming logs.

```
docker compose up --build
```

Open http://localhost — that's it.

---

## Architecture

```
Browser
  │
  ▼
Caddy :80  ──────────────────────────────────────────────────────────
  │                                                                   │
  ├── /           → frontend (nginx serving Vite/React SPA)          │
  ├── /api/*      → backend (Fastify API)                            │
  └── /deploy/*   → per-deployment routes (added dynamically         │
                     via Caddy Admin API at runtime)                  │
                                                                      │
Backend                                                               │
  ├── SQLite (deployments + log_lines)                                │
  ├── BuildKit sidecar → railpack build → Docker image               │
  ├── Docker socket → docker run (container per deployment)          │
  ├── SSE /api/deployments/:id/stream → live log streaming            │
  └── Caddy Admin API → registers /deploy/<id>/* routes              │
                                                                      │
Deployed containers bind to random host ports ────────────────────────
  Caddy proxies to host.docker.internal:<port>
```

### Services (docker-compose)

| Service | Role | Exposed |
|---------|------|---------|
| `caddy` | Reverse proxy / ingress | `:80` (public) |
| `frontend` | React SPA via nginx | internal |
| `backend` | Fastify API + pipeline runner | internal |
| `buildkit` | BuildKit daemon for Railpack | internal (TCP 1234) |

### Why these pieces

**Fastify** — fast, schema-friendly, first-class async. Streaming SSE from it is straightforward: write to `reply.raw` directly, keep the handler alive with a Promise that resolves on `req.raw.close`.

**SQLite + better-sqlite3** — synchronous API makes the log-append path trivial (no async waterfall). WAL mode gives decent concurrent read throughput for the SSE replay. No external dependency to spin up.

**SSE over WebSocket** — SSE is unidirectional (server → client), which is all we need for logs. It's simpler to implement, works through HTTP/1.1 proxies without upgrade negotiation, and EventSource auto-reconnects. The stream replays persisted history on connect so late-joiners see the full log.

**Railpack** — no handwritten Dockerfiles. Railpack detects the runtime (Node, Go, Python, etc.) and produces a minimal image. The backend shells out to `railpack build <dir> --name <tag>` and streams stdout/stderr as log lines. Requires a BuildKit daemon — we run one as a sidecar container and point Railpack at it via `BUILDKIT_HOST=tcp://buildkit:1234`.

**BuildKit sidecar** — Railpack does not use the standard Docker daemon to build images. It creates a BuildKit client over gRPC. The `moby/buildkit` container runs with `--privileged` and listens on TCP 1234. Build layer cache is persisted in a named volume across deploys.

**Caddy Admin API** — Caddy's JSON config API lets us add/remove routes at runtime without touching a file or reloading the process. Each deployment gets a `/deploy/<id>/*` route that reverse-proxies to the container's host port. The route carries an `@id` field so we can PATCH or DELETE it later. `origins ""` in the Caddyfile disables browser-origin enforcement so server-to-server calls from the backend work without a matching Origin header.

**TanStack Query** — handles polling the deployment list (5s interval), cache invalidation on status changes, and mutation state for the deploy form. Keeps the component code clean.

**TanStack Router** — file-based routing. Overkill for a one-pager but it's in the spec and it's the right default for anything that grows.

---

## Pipeline flow

```
1. POST /api/deployments { git_url }
   └── insert deployment (status: pending)
   └── fire-and-forget runPipeline(id)

2. runPipeline
   ├── git clone --depth 1 <url> → /workspace/<id>/
   ├── railpack build /workspace/<id>/ --name brimble-deploy/<id>:latest
   │     (BuildKit at tcp://buildkit:1234 does the actual image build)
   ├── docker create + start  (port binding: random host port → 3000)
   ├── stream container startup logs (5s window)
   └── Caddy Admin API: POST /config/apps/http/servers/srv0/routes/0
       { match: [/deploy/<id>/*], handle: [reverse_proxy host.docker.internal:<port>] }

3. Status transitions: pending → building → deploying → running | failed

4. SSE /api/deployments/:id/stream
   ├── replay log_lines from DB (scroll-back)
   ├── send current status
   └── subscribe to in-process pub/sub (broadcastLog / broadcastStatus)
```

---

## API surface

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/deployments` | List all deployments |
| `GET` | `/api/deployments/:id` | Get one deployment |
| `POST` | `/api/deployments` | Create from Git URL `{ git_url, name? }` |
| `POST` | `/api/deployments/upload` | Create from `.tar.gz` upload |
| `DELETE` | `/api/deployments/:id` | Stop + remove |
| `GET` | `/api/deployments/:id/logs` | Persisted log lines (JSON) |
| `GET` | `/api/deployments/:id/stream` | SSE stream (logs + status events) |

---

## Running locally (without Docker)

Prerequisites: Node 18+, Docker, [Railpack](https://railpack.io), a running Caddy instance, a running BuildKit instance.

```bash
# Start BuildKit
docker run -d --name buildkit --privileged -p 1234:1234 \
  moby/buildkit --addr tcp://0.0.0.0:1234

# Backend
cd backend
npm install
CADDY_ADMIN_URL=http://localhost:2019 \
BUILDKIT_HOST=tcp://localhost:1234 \
npm run dev

# Frontend (separate terminal)
cd frontend
npm install
npm run dev
```

---

## Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3001` | Backend listen port |
| `DB_PATH` | `./data/pipeline.db` | SQLite database path |
| `WORK_DIR` | `./workspace` | Clone/extract working directory |
| `DOCKER_SOCKET` | `/var/run/docker.sock` | Docker socket path |
| `CADDY_ADMIN_URL` | `http://caddy:2019` | Caddy Admin API base URL |
| `CADDY_BASE_DOMAIN` | `localhost` | Domain used in live URLs |
| `BUILDKIT_HOST` | `tcp://buildkit:1234` | BuildKit daemon address for Railpack |

All have sensible defaults — no external accounts needed.

---

## Sample app

A minimal Node.js HTTP server for testing the pipeline end-to-end.

**Repo:** https://github.com/TundeOladejo/brimble-sample-app

To test the full pipeline:

1. Run `docker compose up --build`
2. Open http://localhost
3. Paste `https://github.com/TundeOladejo/brimble-sample-app` into the Git URL field
4. Click Deploy and watch the logs stream live
5. Once status shows **running**, click the live URL — the app responds with JSON

Or package it as a tarball and use the upload tab:

```bash
cd sample-app
tar -czf ../sample.tar.gz .
# then drag sample.tar.gz into the UI upload tab
```

---

## What I'd do with more time

**Rollback / redeploy** — the image tag is already stored per deployment. Redeploying a previous tag is a matter of skipping the build step and running `docker run` with the stored tag. The UI would need a "redeploy" button per deployment.

**Build cache** — Railpack supports `--cache-from` / `--cache-to` with a local registry or a volume mount. The BuildKit volume already persists layer cache between builds — wiring in explicit cache keys per project would make iterative deploys significantly faster.

**Zero-downtime redeploys** — start the new container, wait for its health check to pass, then update the Caddy route and stop the old container. The Caddy Admin API PATCH makes the cutover atomic from the routing perspective.

**Proper log persistence cursor** — the SSE stream currently replays all logs on reconnect. For large deployments this gets heavy. A `?after=<log_id>` query param on the stream endpoint would let the client resume from where it left off.

**Container health checks** — currently we stream 5 seconds of startup logs and assume the container is healthy. A proper health check loop (polling `docker inspect` for the health status) would make the `running` status more meaningful.

**Multi-tenancy / namespacing** — trivial to add a `project_id` column and filter by it. Auth would sit in Caddy (basic auth or JWT forward-auth).

**What I'd rip out** — the `execSync` in the upload route handler. It blocks the event loop. Should be `execFile` with a callback or a proper tar library.

---

## Rough time spent

~14 hours total:
- 1h architecture + API design
- 3h backend (pipeline, SSE, Caddy integration)
- 2h frontend (components, streaming hook, layout)
- 1h Docker/Caddy wiring
- 5h debugging container issues:
  - `better-sqlite3` native addon musl/glibc cross-compilation
  - Railpack binary installation and correct CLI flags (`--name` not `--tag`)
  - BuildKit TCP listener setup (`--addr tcp://0.0.0.0:1234`)
  - Docker CLI version mismatch (apt `docker.io` vs official `docker-ce-cli`)
  - Caddy Admin API origin enforcement (`origins ""`)
  - Caddy server name (`srv0` not `main`)
  - Sample app CommonJS vs ESM
- 1h documentation
- 1h Brimble deploy attempt + feedback

---

## Brimble deploy + feedback

**Deployed URL:** N/A — could not complete signup due to a platform error.

**Feedback:**

I wasn't able to deploy anything on Brimble because I couldn't get past the signup flow. On the two-factor authentication step, the page threw a JavaScript module loading error:

```
Failed to fetch dynamically imported module:
https://app.brimble.io/assets/two-factor-CriA0d09.js
```

The chunk failed to load, the page hung, and there was no fallback — no retry button, no error message to the user, just a broken screen. I tried refreshing and going through signup again and hit the same error each time.

A few things worth flagging:

**The bug itself** — a missing or uncacheable JS chunk during a critical auth flow is a hard blocker. New users hit this before they've seen anything of value. Dynamic imports should have an error boundary or at minimum a user-facing message ("Something went wrong, please refresh") rather than silently breaking.

**The impact** — this isn't a minor UX issue. Signup is the first thing every new user does. If this is reproducible across multiple attempts (it was for me), it's actively losing signups.

**Likely root cause** — the chunk hash `CriA0d09` suggests a content-hashed build artifact. Most probable cause is a stale CDN cache serving an old HTML entry point that references a chunk from a newer build that has since been redeployed. The fix is either aggressive cache invalidation on deploy or ensuring the HTML entry point and its chunks are always deployed atomically so they never get out of sync.

I reached out to @pipe_dev on Twitter as suggested in the task brief to flag this before submitting.

---

## License

MIT
