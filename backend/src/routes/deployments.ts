import type { FastifyInstance } from "fastify";
import { nanoid } from "nanoid";
import path from "path";
import fs from "fs";
import { execFile } from "child_process";
import { fileURLToPath } from "url";
import { z } from "zod";
import {
  insertDeployment,
  listDeployments,
  getDeployment,
  getLogs,
} from "../db.js";
import { runPipeline, stopDeployment } from "../pipeline.js";
import { subscribe } from "../sse.js";
import { nameFromSource } from "../util.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORK_DIR = process.env.WORK_DIR ?? path.join(__dirname, "../../../workspace");

const CreateGitSchema = z.object({
  git_url: z.string().url(),
  name: z.string().optional(),
});

export async function deploymentsRoutes(app: FastifyInstance) {
  // ── GET /api/deployments ──────────────────────────────────────────────────
  app.get("/api/deployments", async (_req, reply) => {
    return reply.send(listDeployments());
  });

  // ── POST /api/deployments (Git URL) ───────────────────────────────────────
  app.post("/api/deployments", async (req, reply) => {
    const parsed = CreateGitSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    const { git_url, name } = parsed.data;
    const id = nanoid(10);

    insertDeployment({
      id,
      name: name ?? nameFromSource(git_url),
      source_type: "git",
      source_url: git_url,
    });

    // Fire-and-forget — pipeline runs async, logs stream via SSE
    runPipeline(id).catch((err) => {
      console.error(`Pipeline error for ${id}:`, err);
    });

    return reply.status(202).send(getDeployment(id));
  });

  // ── POST /api/deployments/upload (file upload) ────────────────────────────
  // IMPORTANT: must be registered before /api/deployments/:id so Fastify
  // doesn't swallow "upload" as the :id parameter.
  app.post("/api/deployments/upload", async (req, reply) => {
    const data = await req.file();
    if (!data) return reply.status(400).send({ error: "No file uploaded" });

    const id = nanoid(10);
    const workDir = path.join(WORK_DIR, id);
    fs.mkdirSync(workDir, { recursive: true });

    // Accept a .tar.gz — save then extract
    const uploadPath = path.join(workDir, "upload.tar.gz");
    await new Promise<void>((resolve, reject) => {
      const ws = fs.createWriteStream(uploadPath);
      data.file.pipe(ws);
      ws.on("finish", resolve);
      ws.on("error", reject);
    });

    // Extract using execFile (non-blocking)
    await new Promise<void>((resolve, reject) => {
      execFile("tar", ["-xzf", "upload.tar.gz"], { cwd: workDir }, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
    fs.unlinkSync(uploadPath);

    const name = data.filename.replace(/\.(tar\.gz|tgz)$/, "") || "upload";

    insertDeployment({
      id,
      name,
      source_type: "upload",
      source_url: null,
    });

    runPipeline(id).catch((err) => {
      console.error(`Pipeline error for ${id}:`, err);
    });

    return reply.status(202).send(getDeployment(id));
  });

  // ── GET /api/deployments/:id ──────────────────────────────────────────────
  app.get<{ Params: { id: string } }>(
    "/api/deployments/:id",
    async (req, reply) => {
      const dep = getDeployment(req.params.id);
      if (!dep) return reply.status(404).send({ error: "Not found" });
      return reply.send(dep);
    }
  );

  // ── DELETE /api/deployments/:id ───────────────────────────────────────────
  app.delete<{ Params: { id: string } }>(
    "/api/deployments/:id",
    async (req, reply) => {
      const dep = getDeployment(req.params.id);
      if (!dep) return reply.status(404).send({ error: "Not found" });

      await stopDeployment(req.params.id);
      return reply.send({ ok: true });
    }
  );

  // ── GET /api/deployments/:id/logs ─────────────────────────────────────────
  // Returns persisted logs (for scroll-back after the fact)
  app.get<{ Params: { id: string } }>(
    "/api/deployments/:id/logs",
    async (req, reply) => {
      const dep = getDeployment(req.params.id);
      if (!dep) return reply.status(404).send({ error: "Not found" });
      return reply.send(getLogs(req.params.id));
    }
  );

  // ── GET /api/deployments/:id/stream ──────────────────────────────────────
  // SSE endpoint — replays persisted logs then streams live events
  app.get<{ Params: { id: string } }>(
    "/api/deployments/:id/stream",
    async (req, reply) => {
      const dep = getDeployment(req.params.id);
      if (!dep) return reply.status(404).send({ error: "Not found" });

      const raw = reply.raw;
      raw.setHeader("Content-Type", "text/event-stream");
      raw.setHeader("Cache-Control", "no-cache");
      raw.setHeader("Connection", "keep-alive");
      raw.setHeader("X-Accel-Buffering", "no"); // disable Nginx/Caddy buffering
      raw.flushHeaders();

      // 1. Replay all persisted logs so late-joiners see history
      const history = getLogs(req.params.id);
      for (const entry of history) {
        raw.write(
          `event: log\ndata: ${JSON.stringify({ stream: entry.stream, line: entry.line })}\n\n`
        );
      }

      // 2. Send current status
      raw.write(
        `event: status\ndata: ${JSON.stringify({ status: dep.status })}\n\n`
      );

      // 3. Subscribe to live events
      const unsubscribe = subscribe(req.params.id, reply);

      // Heartbeat to keep the connection alive through proxies
      const heartbeat = setInterval(() => {
        try {
          raw.write(": heartbeat\n\n");
        } catch {
          clearInterval(heartbeat);
        }
      }, 15_000);

      // Clean up when client disconnects
      req.raw.on("close", () => {
        clearInterval(heartbeat);
        unsubscribe();
      });

      // Keep the handler alive (don't return / close the reply)
      await new Promise<void>((resolve) => {
        req.raw.on("close", resolve);
      });
    }
  );
}
