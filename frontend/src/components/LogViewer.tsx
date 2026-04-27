import { useEffect, useRef } from "react";
import type { StreamLogLine } from "../hooks/useDeploymentStream";

interface Props {
  logs: StreamLogLine[];
  connected: boolean;
}

const STREAM_COLORS = {
  stdout: "#e2e8f0",
  stderr: "#f87171",
  system: "#94a3b8",
};

export function LogViewer({ logs, connected }: Props) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const autoScrollRef = useRef(true);

  // Auto-scroll to bottom when new logs arrive, unless user scrolled up
  useEffect(() => {
    if (autoScrollRef.current && bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [logs]);

  function handleScroll() {
    const el = containerRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    autoScrollRef.current = atBottom;
  }

  return (
    <div style={{ position: "relative" }}>
      <div
        ref={containerRef}
        onScroll={handleScroll}
        style={{
          background: "#0a0a0a",
          border: "1px solid #1e293b",
          borderRadius: 8,
          padding: "12px 16px",
          height: 380,
          overflowY: "auto",
          fontFamily: "'JetBrains Mono', 'Fira Code', 'Cascadia Code', monospace",
          fontSize: 12,
          lineHeight: 1.6,
        }}
      >
        {logs.length === 0 ? (
          <span style={{ color: "#475569" }}>
            {connected ? "Waiting for logs…" : "Connecting…"}
          </span>
        ) : (
          logs.map((entry) => (
            <div
              key={entry.key}
              style={{
                color: STREAM_COLORS[entry.stream],
                whiteSpace: "pre-wrap",
                wordBreak: "break-all",
              }}
            >
              {entry.stream === "stderr" && (
                <span style={{ color: "#f87171", marginRight: 6 }}>ERR</span>
              )}
              {entry.stream === "system" && (
                <span style={{ color: "#64748b", marginRight: 6 }}>SYS</span>
              )}
              {entry.line}
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {/* Connection indicator */}
      <div
        style={{
          position: "absolute",
          top: 10,
          right: 12,
          display: "flex",
          alignItems: "center",
          gap: 5,
          fontSize: 11,
          color: connected ? "#22c55e" : "#ef4444",
        }}
      >
        <span
          style={{
            width: 6,
            height: 6,
            borderRadius: "50%",
            background: connected ? "#22c55e" : "#ef4444",
          }}
        />
        {connected ? "live" : "reconnecting…"}
      </div>
    </div>
  );
}
