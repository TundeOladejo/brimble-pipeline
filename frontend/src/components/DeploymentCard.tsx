import type { Deployment } from "../lib/api";
import { StatusBadge } from "./StatusBadge";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";

interface Props {
  deployment: Deployment;
  isSelected: boolean;
  onSelect: () => void;
}

export function DeploymentCard({ deployment, isSelected, onSelect }: Props) {
  const qc = useQueryClient();

  const stopMutation = useMutation({
    mutationFn: () => api.stopDeployment(deployment.id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["deployments"] }),
  });

  const liveUrl = deployment.status === "running"
    ? `/deploy/${deployment.id}/`
    : null;

  const timeAgo = formatTimeAgo(deployment.created_at);

  return (
    <div
      onClick={onSelect}
      style={{
        background: isSelected ? "#1e293b" : "#111827",
        border: `1px solid ${isSelected ? "#6366f1" : "#1e293b"}`,
        borderRadius: 10,
        padding: "14px 16px",
        cursor: "pointer",
        transition: "all 0.15s",
        userSelect: "none",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
            <span
              style={{
                fontSize: 14,
                fontWeight: 600,
                color: "#f1f5f9",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {deployment.name}
            </span>
            <StatusBadge status={deployment.status} />
          </div>

          <div style={{ fontSize: 11, color: "#475569", display: "flex", gap: 12, flexWrap: "wrap" }}>
            <span>ID: {deployment.id}</span>
            <span>{timeAgo}</span>
            {deployment.image_tag && (
              <span
                style={{
                  fontFamily: "monospace",
                  background: "#0f172a",
                  padding: "1px 6px",
                  borderRadius: 4,
                  color: "#94a3b8",
                }}
              >
                {deployment.image_tag.split("/").pop()}
              </span>
            )}
          </div>

          {liveUrl && (
            <a
              href={liveUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              style={{
                display: "inline-block",
                marginTop: 8,
                fontSize: 12,
                color: "#6366f1",
                textDecoration: "none",
              }}
            >
              {window.location.origin}{liveUrl} ↗
            </a>
          )}
        </div>

        {/* Stop button */}
        {(deployment.status === "running" || deployment.status === "deploying") && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              stopMutation.mutate();
            }}
            disabled={stopMutation.isPending}
            style={{
              background: "transparent",
              border: "1px solid #374151",
              borderRadius: 6,
              color: "#94a3b8",
              fontSize: 12,
              padding: "4px 10px",
              cursor: "pointer",
              flexShrink: 0,
              marginLeft: 12,
            }}
          >
            {stopMutation.isPending ? "…" : "Stop"}
          </button>
        )}
      </div>
    </div>
  );
}

function formatTimeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso + "Z").getTime();
  const s = Math.floor(diff / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}
