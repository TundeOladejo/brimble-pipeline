/**
 * useDeploymentStream
 *
 * Opens an SSE connection to /api/deployments/:id/stream.
 * Replays persisted log history on connect, then streams live events.
 *
 * Returns:
 *   - logs: accumulated log lines (history + live)
 *   - status: latest deployment status from the stream
 */

import { useEffect, useRef, useState, useCallback } from "react";
import { api, type Deployment } from "../lib/api";

export interface StreamLogLine {
  stream: "stdout" | "stderr" | "system";
  line: string;
  key: number;
}

interface UseDeploymentStreamResult {
  logs: StreamLogLine[];
  status: Deployment["status"] | null;
  connected: boolean;
}

let keyCounter = 0;

export function useDeploymentStream(
  deploymentId: string | null
): UseDeploymentStreamResult {
  const [logs, setLogs] = useState<StreamLogLine[]>([]);
  const [status, setStatus] = useState<Deployment["status"] | null>(null);
  const [connected, setConnected] = useState(false);
  const esRef = useRef<EventSource | null>(null);

  const appendLog = useCallback((stream: StreamLogLine["stream"], line: string) => {
    setLogs((prev) => [...prev, { stream, line, key: keyCounter++ }]);
  }, []);

  useEffect(() => {
    if (!deploymentId) return;

    // Reset state when switching deployments
    setLogs([]);
    setStatus(null);
    setConnected(false);

    const url = api.streamUrl(deploymentId);
    const es = new EventSource(url);
    esRef.current = es;

    es.addEventListener("log", (e: MessageEvent) => {
      const data = JSON.parse(e.data) as { stream: StreamLogLine["stream"]; line: string };
      appendLog(data.stream, data.line);
    });

    es.addEventListener("status", (e: MessageEvent) => {
      const data = JSON.parse(e.data) as { status: Deployment["status"] };
      setStatus(data.status);
    });

    es.onopen = () => setConnected(true);

    es.onerror = () => {
      setConnected(false);
      // EventSource auto-reconnects — we just reflect the state
    };

    return () => {
      es.close();
      esRef.current = null;
    };
  }, [deploymentId, appendLog]);

  return { logs, status, connected };
}
