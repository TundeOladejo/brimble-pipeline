/**
 * pipeline.ts
 *
 * Orchestrates the full lifecycle of a deployment:
 *   1. Clone / extract source
 *   2. railpack build → Docker image
 *   3. docker run → container
 *   4. Caddy admin API → route traffic
 *
 * Each step appends structured log lines to the DB so the SSE stream
 * can pick them up in real time.
 */

import { spawn } from "child_process";
import { Writable } from "stream";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import simpleGit from "simple-git";
import Docker from "dockerode";
import {
  insertLog,
  updateDeployment,
  getDeployment,
  type DeploymentStatus,
} from "./db.js";
import { broadcastLog, broadcastStatus } from "./sse.js";
import { updateCaddyRoute, removeCaddyRoute } from "./caddy.js";
import { findFreePort } from "./util.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORK_DIR = process.env.WORK_DIR ?? path.join(__dirname, "../../workspace");
const CADDY_BASE_DOMAIN = process.env.CADDY_BASE_DOMAIN ?? "localhost";

const docker = new Docker({
  socketPath: process.env.DOCKER_SOCKET ?? "/var/run/docker.sock",
  version: "v1.44", // minimum API version — avoids "client too old" errors
});

// ── helpers ──────────────────────────────────────────────────────────────────

function log(
  deploymentId: string,
  line: string,
  stream: "stdout" | "stderr" | "system" = "system"
) {
  insertLog(deploymentId, line, stream);
  broadcastLog(deploymentId, { stream, line });
}

function setStatus(deploymentId: string, status: DeploymentStatus, extra?: {
  image_tag?: string;
  container_id?: string;
  port?: number;
}) {
  updateDeployment(deploymentId, { status, ...extra });
  broadcastStatus(deploymentId, status);
}

/**
 * Run a child process, streaming stdout/stderr as log lines.
 * Resolves with exit code.
 */
function runProcess(
  deploymentId: string,
  cmd: string,
  args: string[],
  cwd: string,
  env?: Record<string, string>
): Promise<number> {
  return new Promise((resolve, reject) => {
    log(deploymentId, `$ ${cmd} ${args.join(" ")}`, "system");

    const proc = spawn(cmd, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });

    proc.stdout.on("data", (chunk: Buffer) => {
      for (const line of chunk.toString().split("\n")) {
        if (line.trim()) log(deploymentId, line, "stdout");
      }
    });

    proc.stderr.on("data", (chunk: Buffer) => {
      for (const line of chunk.toString().split("\n")) {
        if (line.trim()) log(deploymentId, line, "stderr");
      }
    });

    proc.on("error", reject);
    proc.on("close", (code) => resolve(code ?? 1));
  });
}

// ── main pipeline ─────────────────────────────────────────────────────────────

export async function runPipeline(deploymentId: string): Promise<void> {
  const deployment = getDeployment(deploymentId);
  if (!deployment) throw new Error(`Deployment ${deploymentId} not found`);

  const workDir = path.join(WORK_DIR, deploymentId);
  fs.mkdirSync(workDir, { recursive: true });

  try {
    // ── Step 1: Acquire source ──────────────────────────────────────────────
    setStatus(deploymentId, "building");
    log(deploymentId, "=== Step 1/3: Acquiring source ===");

    if (deployment.source_type === "git") {
      if (!deployment.source_url) throw new Error("No source URL provided");
      log(deploymentId, `Cloning ${deployment.source_url}…`);
      const git = simpleGit();
      await git.clone(deployment.source_url, workDir, ["--depth", "1"]);
      log(deploymentId, "Clone complete.");
    } else {
      // Upload: source files already extracted to workDir by the route handler
      log(deploymentId, "Using uploaded source files.");
    }

    // ── Step 2: Railpack build ──────────────────────────────────────────────
    log(deploymentId, "=== Step 2/3: Building image with Railpack ===");

    const imageTag = `brimble-deploy/${deploymentId.toLowerCase()}:latest`;

    // railpack build <dir> --name <tag>
    // Requires BUILDKIT_HOST to be set (inherited from process.env via runProcess)
    const railpackCode = await runProcess(
      deploymentId,
      "railpack",
      ["build", workDir, "--name", imageTag],
      workDir,
      { BUILDKIT_HOST: process.env.BUILDKIT_HOST ?? "tcp://buildkit:1234" }
    );

    if (railpackCode !== 0) {
      throw new Error(`Railpack build failed with exit code ${railpackCode}`);
    }

    log(deploymentId, `Image built: ${imageTag}`);
    updateDeployment(deploymentId, { status: "building", image_tag: imageTag });

    // ── Step 3: Run container ───────────────────────────────────────────────
    log(deploymentId, "=== Step 3/3: Starting container ===");
    setStatus(deploymentId, "deploying", { image_tag: imageTag });

    const port = await findFreePort();
    log(deploymentId, `Allocating host port ${port}`);

    // Stop any previous container for this deployment
    await stopExistingContainer(deploymentId);

    const container = await docker.createContainer({
      Image: imageTag,
      name: `brimble-${deploymentId.toLowerCase()}`,
      Env: [`PORT=3000`],
      ExposedPorts: { "3000/tcp": {} },
      HostConfig: {
        PortBindings: {
          "3000/tcp": [{ HostPort: String(port) }],
        },
        RestartPolicy: { Name: "unless-stopped" },
      },
      Labels: {
        "brimble.deployment": deploymentId,
      },
    });

    await container.start();
    const containerId = container.id;
    log(deploymentId, `Container started: ${containerId.slice(0, 12)}`);

    // Stream container logs for a few seconds to confirm startup
    await streamContainerStartupLogs(deploymentId, container);

    // ── Step 4: Caddy routing ───────────────────────────────────────────────
    log(deploymentId, "Registering route with Caddy…");
    const liveUrl = await updateCaddyRoute(deploymentId, port, CADDY_BASE_DOMAIN);
    log(deploymentId, `Live at: ${liveUrl}`);

    setStatus(deploymentId, "running", { container_id: containerId, port });
    log(deploymentId, "=== Deployment complete ===");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(deploymentId, `ERROR: ${message}`, "stderr");
    setStatus(deploymentId, "failed");
  }
}

// ── helpers ───────────────────────────────────────────────────────────────────

async function stopExistingContainer(deploymentId: string): Promise<void> {
  try {
    const existing = docker.getContainer(`brimble-${deploymentId.toLowerCase()}`);
    const info = await existing.inspect();
    if (info.State.Running) {
      await existing.stop({ t: 5 });
    }
    await existing.remove({ force: true });
  } catch {
    // Container didn't exist — that's fine
  }
}

async function streamContainerStartupLogs(
  deploymentId: string,
  container: Docker.Container
): Promise<void> {
  return new Promise((resolve) => {
    // Give the container 5 seconds of startup log streaming
    const timeout = setTimeout(resolve, 5000);

    container.logs(
      { follow: true, stdout: true, stderr: true, timestamps: false },
      (err, stream) => {
        if (err || !stream) {
          clearTimeout(timeout);
          resolve();
          return;
        }

        const stdoutSink = new Writable({
          write(chunk: Buffer, _enc: BufferEncoding, cb: () => void) {
            for (const line of chunk.toString().split("\n")) {
              if (line.trim()) log(deploymentId, `[container] ${line}`, "stdout");
            }
            cb();
          },
        });

        const stderrSink = new Writable({
          write(chunk: Buffer, _enc: BufferEncoding, cb: () => void) {
            for (const line of chunk.toString().split("\n")) {
              if (line.trim()) log(deploymentId, `[container] ${line}`, "stderr");
            }
            cb();
          },
        });

        docker.modem.demuxStream(stream, stdoutSink, stderrSink);

        stream.on("end", () => {
          clearTimeout(timeout);
          resolve();
        });

        setTimeout(() => {
          (stream as NodeJS.ReadableStream & { destroy?: () => void }).destroy?.();
          clearTimeout(timeout);
          resolve();
        }, 5000);
      }
    );
  });
}

export async function stopDeployment(deploymentId: string): Promise<void> {
  await stopExistingContainer(deploymentId);
  await removeCaddyRoute(deploymentId);
  setStatus(deploymentId, "stopped");
  log(deploymentId, "Deployment stopped.");
}
