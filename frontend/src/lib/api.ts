export const API_BASE = import.meta.env.VITE_API_URL ?? "";

export interface Deployment {
  id: string;
  name: string;
  source_type: "git" | "upload";
  source_url: string | null;
  status: "pending" | "building" | "deploying" | "running" | "failed" | "stopped";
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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...init?.headers },
    ...init,
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${res.status}: ${body}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  listDeployments: () => request<Deployment[]>("/api/deployments"),

  getDeployment: (id: string) => request<Deployment>(`/api/deployments/${id}`),

  createDeployment: (body: { git_url: string; name?: string }) =>
    request<Deployment>("/api/deployments", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  uploadDeployment: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return fetch(`${API_BASE}/api/deployments/upload`, {
      method: "POST",
      body: form,
    }).then((r) => {
      if (!r.ok) throw new Error(`Upload failed: ${r.status}`);
      return r.json() as Promise<Deployment>;
    });
  },

  getLogs: (id: string) => request<LogLine[]>(`/api/deployments/${id}/logs`),

  stopDeployment: (id: string) =>
    request<{ ok: boolean }>(`/api/deployments/${id}`, { method: "DELETE" }),

  streamUrl: (id: string) => `${API_BASE}/api/deployments/${id}/stream`,
};
