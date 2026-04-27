import { useState, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type Deployment } from "../lib/api";

interface Props {
  onDeployed: (dep: Deployment) => void;
}

export function DeployForm({ onDeployed }: Props) {
  const [tab, setTab] = useState<"git" | "upload">("git");
  const [gitUrl, setGitUrl] = useState("");
  const [name, setName] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();

  const gitMutation = useMutation({
    mutationFn: () => api.createDeployment({ git_url: gitUrl, name: name || undefined }),
    onSuccess: (dep) => {
      qc.invalidateQueries({ queryKey: ["deployments"] });
      setGitUrl("");
      setName("");
      onDeployed(dep);
    },
  });

  const uploadMutation = useMutation({
    mutationFn: (file: File) => api.uploadDeployment(file),
    onSuccess: (dep) => {
      qc.invalidateQueries({ queryKey: ["deployments"] });
      onDeployed(dep);
    },
  });

  const isPending = gitMutation.isPending || uploadMutation.isPending;

  function handleFile(file: File) {
    uploadMutation.mutate(file);
  }

  const inputStyle: React.CSSProperties = {
    width: "100%",
    background: "#111827",
    border: "1px solid #1e293b",
    borderRadius: 6,
    padding: "10px 14px",
    color: "#e2e8f0",
    fontSize: 14,
    outline: "none",
  };

  const btnStyle: React.CSSProperties = {
    background: isPending ? "#1e293b" : "#6366f1",
    color: "#fff",
    border: "none",
    borderRadius: 6,
    padding: "10px 20px",
    fontSize: 14,
    fontWeight: 600,
    cursor: isPending ? "not-allowed" : "pointer",
    transition: "background 0.15s",
  };

  const tabStyle = (active: boolean): React.CSSProperties => ({
    padding: "6px 16px",
    borderRadius: 6,
    border: "none",
    background: active ? "#1e293b" : "transparent",
    color: active ? "#e2e8f0" : "#64748b",
    cursor: "pointer",
    fontSize: 13,
    fontWeight: 500,
  });

  return (
    <div
      style={{
        background: "#111827",
        border: "1px solid #1e293b",
        borderRadius: 12,
        padding: 24,
      }}
    >
      <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 16, color: "#f1f5f9" }}>
        New Deployment
      </h2>

      {/* Tabs */}
      <div style={{ display: "flex", gap: 4, marginBottom: 20 }}>
        <button style={tabStyle(tab === "git")} onClick={() => setTab("git")}>
          Git URL
        </button>
        <button style={tabStyle(tab === "upload")} onClick={() => setTab("upload")}>
          Upload .tar.gz
        </button>
      </div>

      {tab === "git" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (gitUrl) gitMutation.mutate();
          }}
          style={{ display: "flex", flexDirection: "column", gap: 12 }}
        >
          <input
            style={inputStyle}
            placeholder="https://github.com/user/repo"
            value={gitUrl}
            onChange={(e) => setGitUrl(e.target.value)}
            required
          />
          <input
            style={inputStyle}
            placeholder="Name (optional)"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {gitMutation.isError && (
            <p style={{ color: "#f87171", fontSize: 13 }}>
              {(gitMutation.error as Error).message}
            </p>
          )}
          <button type="submit" style={btnStyle} disabled={isPending}>
            {isPending ? "Deploying…" : "Deploy"}
          </button>
        </form>
      ) : (
        <div>
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files[0];
              if (file) handleFile(file);
            }}
            onClick={() => fileRef.current?.click()}
            style={{
              border: `2px dashed ${dragOver ? "#6366f1" : "#1e293b"}`,
              borderRadius: 8,
              padding: "32px 16px",
              textAlign: "center",
              cursor: "pointer",
              color: "#64748b",
              fontSize: 14,
              transition: "border-color 0.15s",
              marginBottom: 12,
            }}
          >
            {isPending ? "Uploading…" : "Drop a .tar.gz here or click to browse"}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".tar.gz,.tgz,application/gzip,application/x-gzip,application/x-tar,application/x-compressed"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFile(file);
            }}
          />
          {uploadMutation.isError && (
            <p style={{ color: "#f87171", fontSize: 13 }}>
              {(uploadMutation.error as Error).message}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
