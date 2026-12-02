import { startServer } from "./server";

const port = Number(process.env.PORT ?? "3000");
const server = startServer({ port, dataDir: process.env.DATA_DIR ?? "data", staticDir: process.env.STATIC_DIR ?? "dist" });

console.log(`intake server (local only) on http://localhost:${server.port}`);
