import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.DB_PATH ?? path.join(__dirname, "../../data/pipeline.db");

// Ensure data directory exists
import fs from "fs";
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH);

// Enable WAL mode for better concurrent read performance
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS deployments (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    source_type TEXT NOT NULL CHECK(source_type IN ('git', 'upload')),
    source_url  TEXT,
    status      TEXT NOT NULL DEFAULT 'pending'
                  CHECK(status IN ('pending','building','deploying','running','failed','stopped')),
    image_tag   TEXT,
    container_id TEXT,
    port        INTEGER,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS log_lines (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    deployment_id TEXT NOT NULL REFERENCES deployments(id) ON DELETE CASCADE,
    stream        TEXT NOT NULL DEFAULT 'stdout' CHECK(stream IN ('stdout','stderr','system')),
    line          TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_log_lines_deployment ON log_lines(deployment_id, id);
`);

export type DeploymentStatus =
  | "pending"
  | "building"
  | "deploying"
  | "running"
  | "failed"
  | "stopped";

export interface Deployment {
  id: string;
  name: string;
  source_type: "git" | "upload";
  source_url: string | null;
  status: DeploymentStatus;
  image_tag: string | null;
  container_id: string | null;
  port: number | null;
  created_at: string;
  updated_at: string;
}

export interface LogLine {
  id: number;
  deployment_id: string;
  stream: "stdout" | "stderr" | "system";
  line: string;
  created_at: string;
}

// ── Deployment queries ──────────────────────────────────────────────────────

const stmtInsertDeployment = db.prepare<{
  id: string;
  name: string;
  source_type: string;
  source_url: string | null;
}>(`
  INSERT INTO deployments (id, name, source_type, source_url)
  VALUES (@id, @name, @source_type, @source_url)
`);

const stmtUpdateStatus = db.prepare<{
  status: string;
  image_tag?: string | null;
  container_id?: string | null;
  port?: number | null;
  id: string;
}>(`
  UPDATE deployments
  SET status = @status,
      image_tag = COALESCE(@image_tag, image_tag),
      container_id = COALESCE(@container_id, container_id),
      port = COALESCE(@port, port),
      updated_at = datetime('now')
  WHERE id = @id
`);

const stmtGetDeployment = db.prepare<[string]>(
  `SELECT * FROM deployments WHERE id = ?`
);

const stmtListDeployments = db.prepare(
  `SELECT * FROM deployments ORDER BY created_at DESC`
);

export function insertDeployment(params: {
  id: string;
  name: string;
  source_type: "git" | "upload";
  source_url: string | null;
}): void {
  stmtInsertDeployment.run(params);
}

export function updateDeployment(
  id: string,
  fields: {
    status: DeploymentStatus;
    image_tag?: string | null;
    container_id?: string | null;
    port?: number | null;
  }
): void {
  stmtUpdateStatus.run({
    id,
    status: fields.status,
    // better-sqlite3 requires all named parameters to be present.
    // Default optional fields to null so COALESCE keeps the existing value.
    image_tag: fields.image_tag ?? null,
    container_id: fields.container_id ?? null,
    port: fields.port ?? null,
  });
}

export function getDeployment(id: string): Deployment | undefined {
  return stmtGetDeployment.get(id) as Deployment | undefined;
}

export function listDeployments(): Deployment[] {
  return stmtListDeployments.all() as Deployment[];
}

// ── Log queries ─────────────────────────────────────────────────────────────

const stmtInsertLog = db.prepare<{
  deployment_id: string;
  stream: string;
  line: string;
}>(`
  INSERT INTO log_lines (deployment_id, stream, line)
  VALUES (@deployment_id, @stream, @line)
`);

const stmtGetLogs = db.prepare<[string]>(
  `SELECT * FROM log_lines WHERE deployment_id = ? ORDER BY id ASC`
);

const stmtGetLogsSince = db.prepare<[string, number]>(
  `SELECT * FROM log_lines WHERE deployment_id = ? AND id > ? ORDER BY id ASC`
);

export function insertLog(
  deployment_id: string,
  line: string,
  stream: "stdout" | "stderr" | "system" = "stdout"
): void {
  stmtInsertLog.run({ deployment_id, stream, line });
}

export function getLogs(deployment_id: string): LogLine[] {
  return stmtGetLogs.all(deployment_id) as LogLine[];
}

export function getLogsSince(deployment_id: string, afterId: number): LogLine[] {
  return stmtGetLogsSince.all(deployment_id, afterId) as LogLine[];
}
