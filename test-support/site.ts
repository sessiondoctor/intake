// A real local web site for audit tests: a Bun server on 127.0.0.1 that answers from a table of paths. Every path asked is recorded.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export type Answer = { body: string; type?: string; status?: number; delayMs?: number; headers?: Record<string, string> };

export type LocalSite = { port: number; host: string; hits: string[]; agents: string[]; hosts: string[]; stop: () => void };

const fixture = (name: string): string => readFileSync(join(import.meta.dir, "..", "src", "audit", "fixtures", name), "utf8");

// The finished example site: every check passes. Files are served at the paths the audit asks for.
export const goodSite = (): Record<string, Answer> => ({
	"/": { body: fixture("good.html"), type: "text/html", headers: { link: '</.well-known/ard.json>; rel="ard"' } },
	"/robots.txt": { body: "User-agent: *\nAllow: /\nAgentmap: https://harbordental.example/.well-known/ard.json\nSitemap: https://harbordental.example/sitemap.xml\n", type: "text/plain" },
	"/sitemap.xml": { body: fixture("sitemap.xml"), type: "application/xml" },
	"/llms.txt": { body: "# Harbor Dental\n> Family dentist in Portland\n", type: "text/plain" },
	"/.well-known/ard.json": { body: '{"version":"1.0","resources":[{"type":"llms"}]}', type: "application/json" },
	"/.well-known/mcp/server-card.json": { body: '{"name":"Harbor Dental tools","url":"https://harbordental.example/mcp"}', type: "application/json" },
});

// byHost answers a request by the name in its Host header (no port) when that name has a table; other names get answers.
export const localSite = (answers: Record<string, Answer>, byHost: Record<string, Record<string, Answer>> = {}): LocalSite => {
	const hits: string[] = [];
	const agents: string[] = [];
	const hosts: string[] = [];
	const server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: async (req) => {
			const path = new URL(req.url).pathname;
			hits.push(path);
			agents.push(req.headers.get("user-agent") ?? "");
			const name = (req.headers.get("host") ?? "").split(":")[0];
			hosts.push(name);
			const a = (byHost[name] ?? answers)[path];
			if (a === undefined) return new Response("Not found", { status: 404, headers: { "content-type": "text/html" } });
			if (a.delayMs) await Bun.sleep(a.delayMs);
			return new Response(a.body, { status: a.status ?? 200, headers: { "content-type": a.type ?? "text/plain", ...a.headers } });
		},
	});
	return { port: server.port as number, host: `127.0.0.1:${server.port}`, hits, agents, hosts, stop: () => void server.stop(true) };
};
