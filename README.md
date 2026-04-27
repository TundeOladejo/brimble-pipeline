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
  ├── Docker socket → railpack build + docker run                     │
  ├── SSE /api/deployments/:id/stream → live log streaming            │
  └── Caddy Admin API → registers /deploy/<id>/* routes              │
                                                                      │
Deployed containers bind to random host ports ────────────────────────
  Caddy proxies to host.docker.internal:<port>
```

### Why these pieces

**Fastify** — fast, schema-friendly, first-class async. Streaming SSE from it is straightforward: write to `reply.raw` directly, keep the handler alive with a Promise that resolves on `req.raw.close`.

**SQLite + better-sqlite3** — synchronous API makes the log-append path trivial (no async waterfall). WAL mode gives decent concurrent read throughput for the SSE replay. No external dependency to spin up.

**SSE over WebSocket** — SSE is unidirectional (server → client), which is all we need for logs. It's simpler to implement, works through HTTP/1.1 proxies without upgrade negotiation, and EventSource auto-reconnects. The stream replays persisted history on connect so late-joiners see the full log.

**Railpack** — no handwritten Dockerfiles. Railpack detects the runtime (Node, Go, Python, etc.) and produces a minimal image. The backend shells out to `railpack build <dir> --tag <tag>` and streams stdout/stderr as log lines.

**Caddy Admin API** — Caddy's JSON config API lets us add/remove routes at runtime without touching a file or reloading the process. Each deployment gets a `/deploy/<id>/*` route that reverse-proxies to the container's host port. The route carries a `@id` field so we can PATCH or DELETE it later.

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
   ├── railpack build /workspace/<id>/ --tag brimble-deploy/<id>:latest
   ├── docker create + start  (port binding: random host port → 3000)
   ├── stream container startup logs (5s window)
   └── Caddy Admin API: POST /config/apps/http/servers/main/routes/0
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

Prerequisites: Node 18+, Docker, [Railpack](https://railpack.io), a running Caddy instance.

```bash
# Backend
cd backend
npm install
CADDY_ADMIN_URL=http://localhost:2019 npm run dev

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

All have sensible defaults — no external accounts needed.

---

## Sample app

`sample-app/` is a minimal Node.js HTTP server. To test the pipeline end-to-end:

1. Push it to a public GitHub repo (or use the included one).
2. Paste the Git URL into the UI.
3. Watch it build and go live at `http://localhost/deploy/<id>/`.

Or package it as a tarball and use the upload tab:

```bash
cd sample-app
tar -czf ../sample.tar.gz .
# then drag sample.tar.gz into the UI
```

---

## What I'd do with more time

**Rollback / redeploy** — the image tag is already stored per deployment. Redeploying a previous tag is a matter of skipping the build step and running `docker run` with the stored tag. The UI would need a "redeploy" button per deployment.

**Build cache** — Railpack supports `--cache-from` / `--cache-to` with a local registry or a volume mount. Wiring that in would cut rebuild times significantly for iterative deploys.

**Zero-downtime redeploys** — start the new container, wait for its health check to pass, then update the Caddy route and stop the old container. The Caddy Admin API PATCH makes the cutover atomic from the routing perspective.

**Proper log persistence cursor** — the SSE stream currently replays all logs on reconnect. For large deployments this gets heavy. A `?after=<log_id>` query param on the stream endpoint would let the client resume from where it left off.

**Container health checks** — currently we stream 5 seconds of startup logs and assume the container is healthy. A proper health check loop (polling `docker inspect` for the health status) would make the `running` status more meaningful.

**Multi-tenancy / namespacing** — trivial to add a `project_id` column and filter by it. Auth would sit in Caddy (basic auth or JWT forward-auth).

**What I'd rip out** — the `execSync` in the upload route handler. It blocks the event loop. Should be `execFile` with a callback or a proper tar library.

---

## Rough time spent

~6 hours total:
- 1h architecture + API design
- 2h backend (pipeline, SSE, Caddy integration)
- 2h frontend (components, streaming hook, layout)
- 1h Docker/Caddy wiring + README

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

---

## License

MIT
