import { handoffConfig } from "./src/onboard";
import { startServer } from "./server";

const port = Number(process.env.PORT ?? "3000");
const handoff = handoffConfig(process.env) ?? undefined;
const server = startServer({ port, dataDir: process.env.DATA_DIR ?? "data", staticDir: process.env.STATIC_DIR ?? "dist", handoff });

console.log(`intake server (local only) on http://localhost:${server.port}; control plane handoff ${handoff ? `on (${handoff.apiUrl})` : "off"}`);
