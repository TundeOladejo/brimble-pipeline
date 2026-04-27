import Fastify from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import { deploymentsRoutes } from "./routes/deployments.js";

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? "0.0.0.0";

const app = Fastify({
  logger: {
    transport: {
      target: "pino-pretty",
      options: { colorize: true },
    },
  },
});

await app.register(cors, {
  origin: true, // reflect request origin — fine for local dev
});

await app.register(multipart, {
  limits: { fileSize: 100 * 1024 * 1024 }, // 100 MB
});

await app.register(deploymentsRoutes);

// Health check
app.get("/health", async () => ({ ok: true }));

try {
  await app.listen({ port: PORT, host: HOST });
  console.log(`Backend listening on ${HOST}:${PORT}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
