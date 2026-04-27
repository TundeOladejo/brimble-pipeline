import type { Deployment } from "../lib/api";

const COLORS: Record<Deployment["status"], string> = {
  pending:   "#94a3b8",
  building:  "#f59e0b",
  deploying: "#3b82f6",
  running:   "#22c55e",
  failed:    "#ef4444",
  stopped:   "#6b7280",
};

const LABELS: Record<Deployment["status"], string> = {
  pending:   "pending",
  building:  "building…",
  deploying: "deploying…",
  running:   "running",
  failed:    "failed",
  stopped:   "stopped",
};

interface Props {
  status: Deployment["status"];
}

export function StatusBadge({ status }: Props) {
  const color = COLORS[status];
  const isActive = status === "building" || status === "deploying";

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        fontSize: 12,
        fontWeight: 600,
        color,
        textTransform: "uppercase",
        letterSpacing: "0.05em",
      }}
    >
      <span
        style={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: color,
          animation: isActive ? "pulse 1.2s ease-in-out infinite" : "none",
        }}
      />
      {LABELS[status]}
      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.4; transform: scale(0.8); }
        }
      `}</style>
    </span>
  );
}
