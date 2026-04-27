import { createRoute } from "@tanstack/react-router";
import { Route as rootRoute } from "./__root";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { api, type Deployment } from "../lib/api";
import { DeployForm } from "../components/DeployForm";
import { DeploymentCard } from "../components/DeploymentCard";
import { LogViewer } from "../components/LogViewer";
import { StatusBadge } from "../components/StatusBadge";
import { useDeploymentStream } from "../hooks/useDeploymentStream";

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: HomePage,
});

function HomePage() {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const { data: deployments = [], isLoading } = useQuery({
    queryKey: ["deployments"],
    queryFn: api.listDeployments,
    refetchInterval: 5_000,
  });

  // Auto-select the most recent deployment on first load
  useEffect(() => {
    if (!selectedId && deployments.length > 0) {
      setSelectedId(deployments[0].id);
    }
  }, [deployments, selectedId]);

  const selected = deployments.find((d) => d.id === selectedId) ?? null;

  const { logs, status: streamStatus, connected } = useDeploymentStream(selectedId);

  // Merge stream status into the selected deployment for display
  const displayStatus = (streamStatus ?? selected?.status) as Deployment["status"] | undefined;

  // Refresh list when stream reports a terminal status
  useEffect(() => {
    if (streamStatus === "running" || streamStatus === "failed" || streamStatus === "stopped") {
      qc.invalidateQueries({ queryKey: ["deployments"] });
    }
  }, [streamStatus, qc]);

  function handleDeployed(dep: Deployment) {
    qc.invalidateQueries({ queryKey: ["deployments"] });
    setSelectedId(dep.id);
  }

  return (
    <div style={{ maxWidth: 1200, margin: "0 auto", padding: "32px 24px" }}>
      {/* Header */}
      <div style={{ marginBottom: 32 }}>
        <h1 style={{ fontSize: 24, fontWeight: 800, color: "#f1f5f9", letterSpacing: "-0.02em" }}>
          Brimble Pipeline
        </h1>
        <p style={{ color: "#64748b", fontSize: 14, marginTop: 4 }}>
          Build, deploy, and route containerised apps — powered by Railpack + Caddy.
        </p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "340px 1fr", gap: 24, alignItems: "start" }}>
        {/* Left column */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <DeployForm onDeployed={handleDeployed} />

          <div>
            <h3 style={{ fontSize: 13, fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 10 }}>
              Deployments {deployments.length > 0 && `(${deployments.length})`}
            </h3>

            {isLoading ? (
              <p style={{ color: "#475569", fontSize: 13 }}>Loading…</p>
            ) : deployments.length === 0 ? (
              <p style={{ color: "#475569", fontSize: 13 }}>No deployments yet.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {deployments.map((dep) => (
                  <DeploymentCard
                    key={dep.id}
                    deployment={dep}
                    isSelected={dep.id === selectedId}
                    onSelect={() => setSelectedId(dep.id)}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right column — detail panel */}
        <div>
          {selected ? (
            <div
              style={{
                background: "#111827",
                border: "1px solid #1e293b",
                borderRadius: 12,
                padding: 24,
              }}
            >
              {/* Detail header */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 }}>
                <div>
                  <h2 style={{ fontSize: 18, fontWeight: 700, color: "#f1f5f9", marginBottom: 4 }}>
                    {selected.name}
                  </h2>
                  {selected.source_url && (
                    <a
                      href={selected.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ fontSize: 12, color: "#6366f1", textDecoration: "none" }}
                    >
                      {selected.source_url}
                    </a>
                  )}
                </div>
                {displayStatus && <StatusBadge status={displayStatus} />}
              </div>

              {/* Metadata grid */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(3, 1fr)",
                  gap: 12,
                  marginBottom: 20,
                }}
              >
                <MetaItem label="ID" value={selected.id} mono />
                <MetaItem
                  label="Image"
                  value={selected.image_tag?.split("/").pop() ?? "—"}
                  mono
                />
                <MetaItem
                  label="Live URL"
                  value={
                    displayStatus === "running"
                      ? `/deploy/${selected.id}/`
                      : "—"
                  }
                  link={displayStatus === "running" ? `/deploy/${selected.id}/` : undefined}
                />
              </div>

              {/* Log viewer */}
              <div>
                <h3 style={{ fontSize: 13, fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 10 }}>
                  Build &amp; Deploy Logs
                </h3>
                <LogViewer logs={logs} connected={connected} />
              </div>
            </div>
          ) : (
            <div
              style={{
                background: "#111827",
                border: "1px solid #1e293b",
                borderRadius: 12,
                padding: 48,
                textAlign: "center",
                color: "#475569",
              }}
            >
              Select a deployment or create a new one.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MetaItem({
  label,
  value,
  mono,
  link,
}: {
  label: string;
  value: string;
  mono?: boolean;
  link?: string;
}) {
  return (
    <div
      style={{
        background: "#0f172a",
        borderRadius: 8,
        padding: "10px 12px",
      }}
    >
      <div style={{ fontSize: 11, color: "#475569", marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.06em" }}>
        {label}
      </div>
      {link ? (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            fontSize: 13,
            color: "#6366f1",
            fontFamily: mono ? "monospace" : "inherit",
            textDecoration: "none",
            wordBreak: "break-all",
          }}
        >
          {value} ↗
        </a>
      ) : (
        <div
          style={{
            fontSize: 13,
            color: "#94a3b8",
            fontFamily: mono ? "monospace" : "inherit",
            wordBreak: "break-all",
          }}
        >
          {value}
        </div>
      )}
    </div>
  );
}
