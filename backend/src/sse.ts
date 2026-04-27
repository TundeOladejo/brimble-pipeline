/**
 * sse.ts
 *
 * In-process pub/sub for Server-Sent Events.
 *
 * Each deployment gets a channel. Route handlers subscribe a Response
 * object; the pipeline calls broadcastLog / broadcastStatus to push
 * events to all active subscribers.
 *
 * Subscribers are cleaned up automatically when the client disconnects.
 */

import type { FastifyReply } from "fastify";

interface Subscriber {
  reply: FastifyReply;
}

// deploymentId → set of active SSE subscribers
const channels = new Map<string, Set<Subscriber>>();

function getChannel(deploymentId: string): Set<Subscriber> {
  if (!channels.has(deploymentId)) {
    channels.set(deploymentId, new Set());
  }
  return channels.get(deploymentId)!;
}

export function subscribe(deploymentId: string, reply: FastifyReply): () => void {
  const sub: Subscriber = { reply };
  getChannel(deploymentId).add(sub);

  return () => {
    getChannel(deploymentId).delete(sub);
  };
}

function send(deploymentId: string, event: string, data: unknown): void {
  const channel = channels.get(deploymentId);
  if (!channel || channel.size === 0) return;

  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

  for (const sub of channel) {
    try {
      sub.reply.raw.write(payload);
    } catch {
      // Client disconnected mid-write — remove it
      channel.delete(sub);
    }
  }
}

export function broadcastLog(
  deploymentId: string,
  data: { stream: string; line: string }
): void {
  send(deploymentId, "log", data);
}

export function broadcastStatus(
  deploymentId: string,
  status: string
): void {
  send(deploymentId, "status", { status });
}
