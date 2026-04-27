import net from "net";

/**
 * Find a free TCP port on the host by binding to port 0 and reading
 * what the OS assigned.
 */
export function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close();
        reject(new Error("Could not determine free port"));
        return;
      }
      const port = addr.port;
      server.close(() => resolve(port));
    });
    server.on("error", reject);
  });
}

/**
 * Derive a human-readable name from a Git URL or filename.
 * e.g. "https://github.com/user/my-app.git" → "my-app"
 */
export function nameFromSource(source: string): string {
  return source
    .replace(/\.git$/, "")
    .split("/")
    .filter(Boolean)
    .pop() ?? "deployment";
}
