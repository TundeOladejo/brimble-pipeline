/**
 * caddy.ts
 *
 * Manages Caddy routes via the Caddy Admin API (JSON config).
 *
 * Each deployment gets a path-based route:
 *   /deploy/<id>/* → http://localhost:<port>/
 *
 * We use Caddy's dynamic config API so no file reloads are needed.
 * The Caddyfile bootstraps the admin listener; everything else is
 * managed here at runtime.
 */

const CADDY_ADMIN = process.env.CADDY_ADMIN_URL ?? "http://caddy:2019";

interface CaddyRoute {
  "@id": string;
  match: Array<{ path: string[] }>;
  handle: Array<{
    handler: string;
    routes?: CaddyRoute[];
    upstreams?: Array<{ dial: string }>;
    strip_path_prefix?: string;
  }>;
  terminal: boolean;
}

function routeId(deploymentId: string): string {
  return `brimble-${deploymentId}`;
}

function buildRoute(deploymentId: string, port: number): CaddyRoute {
  const prefix = `/deploy/${deploymentId}`;
  return {
    "@id": routeId(deploymentId),
    match: [{ path: [`${prefix}`, `${prefix}/*`] }],
    handle: [
      {
        handler: "subroute",
        routes: [
          {
            "@id": `${routeId(deploymentId)}-strip`,
            match: [{ path: [`${prefix}/*`] }],
            handle: [
              {
                handler: "rewrite",
                strip_path_prefix: prefix,
              } as unknown as CaddyRoute["handle"][0],
            ],
            terminal: false,
          },
          {
            "@id": `${routeId(deploymentId)}-proxy`,
            match: [],
            handle: [
              {
                handler: "reverse_proxy",
                upstreams: [{ dial: `host.docker.internal:${port}` }],
              },
            ],
            terminal: true,
          },
        ],
      },
    ],
    terminal: true,
  };
}

export async function updateCaddyRoute(
  deploymentId: string,
  port: number,
  baseDomain: string
): Promise<string> {
  const route = buildRoute(deploymentId, port);
  const id = routeId(deploymentId);

  // Try PATCH first (update existing), fall back to POST (create new)
  const patchRes = await fetch(`${CADDY_ADMIN}/id/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(route),
  });

  if (!patchRes.ok) {
    // Route doesn't exist yet — add it to the server's routes array
    const postRes = await fetch(
      `${CADDY_ADMIN}/config/apps/http/servers/main/routes/0`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(route),
      }
    );

    if (!postRes.ok) {
      const body = await postRes.text();
      throw new Error(`Caddy route creation failed: ${postRes.status} ${body}`);
    }
  }

  return `http://${baseDomain}/deploy/${deploymentId}/`;
}

export async function removeCaddyRoute(deploymentId: string): Promise<void> {
  const id = routeId(deploymentId);
  await fetch(`${CADDY_ADMIN}/id/${id}`, { method: "DELETE" }).catch(() => {
    // Best-effort — if Caddy is down we still want the deployment marked stopped
  });
}
