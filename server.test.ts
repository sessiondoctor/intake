import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "./server";
import { buildFindings } from "./src/scan/findings";

let dir: string;
let staticDir: string;
let server: ReturnType<typeof startServer>;
const url = (p: string) => `http://localhost:${server.port}${p}`;
const post = (p: string, body: string) => fetch(url(p), { method: "POST", body, headers: { "content-type": "application/json" } });
const lines = (file: string) =>
	existsSync(join(dir, file))
		? readFileSync(join(dir, file), "utf8")
				.split("\n")
				.filter((l) => l !== "")
		: [];

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "intake-data-"));
	staticDir = mkdtempSync(join(tmpdir(), "intake-static-"));
	writeFileSync(join(staticDir, "index.html"), "<h1>hello</h1>");
	mkdirSync(join(staticDir, "assets"));
	writeFileSync(join(staticDir, "assets", "a.js"), "console.log(1)");
	server = startServer({ port: 0, dataDir: dir, staticDir });
});

afterEach(() => {
	server.stop();
	rmSync(dir, { recursive: true, force: true });
	rmSync(staticDir, { recursive: true, force: true });
});

describe("server", () => {
	test("POST /event appends a line", async () => {
		const res = await post("/event", JSON.stringify({ type: "started", at: 5, session: "s1" }));
		expect(res.status).toBe(204);
		const l = lines("events.jsonl");
		expect(l.length).toBe(1);
		expect(JSON.parse(l[0])).toEqual({ type: "started", at: 5, session: "s1", pack: "restaurant" });
	});

	test("POST /event with an unknown type returns 400", async () => {
		const res = await post("/event", JSON.stringify({ type: "pageview", session: "s1" }));
		expect(res.status).toBe(400);
		expect(lines("events.jsonl").length).toBe(0);
	});

	test("POST /submit without consent returns 400", async () => {
		const res = await post("/submit", JSON.stringify({ email: "a@b.co", session: "s1" }));
		expect(res.status).toBe(400);
		const res2 = await post("/submit", JSON.stringify({ email: "a@b.co", consent: "true", session: "s1" }));
		expect(res2.status).toBe(400);
		expect(lines("submissions.jsonl").length).toBe(0);
	});

	test("POST /submit with a bad email returns 400", async () => {
		const res = await post("/submit", JSON.stringify({ email: "nope", consent: true, session: "s1" }));
		expect(res.status).toBe(400);
		expect(lines("submissions.jsonl").length).toBe(0);
	});

	test("POST /submit with consent writes one line", async () => {
		const body = { email: "Owner@Example.com", consent: true, session: "s1", profile: { name: "Joe" }, rules: [{ id: "x" }] };
		const res = await post("/submit", JSON.stringify(body));
		expect(res.status).toBe(200);
		const l = lines("submissions.jsonl");
		expect(l.length).toBe(1);
		const row = JSON.parse(l[0]);
		expect(row.email).toBe("owner@example.com");
		expect(row.consent).toBe(true);
		expect(row.profile.name).toBe("Joe");
		expect(typeof row.at).toBe("number");
	});

	test("a second submit with the same email and session is ignored", async () => {
		const body = JSON.stringify({ email: "a@b.co", consent: true, session: "s1" });
		await post("/submit", body);
		const res = await post("/submit", body);
		expect(res.status).toBe(200);
		expect(lines("submissions.jsonl").length).toBe(1);
	});

	test("oversized body returns 413", async () => {
		const res = await post("/event", JSON.stringify({ type: "started", session: "x".repeat(21000) }));
		expect(res.status).toBe(413);
		expect(lines("events.jsonl").length).toBe(0);
	});

	test("malformed JSON returns 400 and the server keeps answering", async () => {
		const res = await post("/event", "{not json");
		expect(res.status).toBe(400);
		const res2 = await post("/submit", "[1,");
		expect(res2.status).toBe(400);
		const ok = await fetch(url("/"));
		expect(ok.status).toBe(200);
	});

	test("GET / and assets come from the static directory", async () => {
		expect(await (await fetch(url("/"))).text()).toContain("hello");
		expect(await (await fetch(url("/assets/a.js"))).text()).toContain("console.log");
	});

	test("unknown paths and path traversal return 404", async () => {
		expect((await fetch(url("/missing.txt"))).status).toBe(404);
		const res = await fetch(url("/%2e%2e/%2e%2e/package.json"));
		expect(res.status).toBe(404);
	});

	test("wrong method returns 405", async () => {
		expect((await fetch(url("/event"))).status).toBe(405);
	});

	test("POST /event stores the pack id", async () => {
		expect((await post("/event", JSON.stringify({ type: "started", at: 6, session: "s2", pack: "contractor" }))).status).toBe(204);
		expect(JSON.parse(lines("events.jsonl")[0])).toEqual({ type: "started", at: 6, session: "s2", pack: "contractor" });
	});

	test("POST /event with an unknown pack returns 400 and stores nothing", async () => {
		for (const pack of ["plumber", 5, "toString"]) {
			expect((await post("/event", JSON.stringify({ type: "started", session: "s3", pack }))).status).toBe(400);
		}
		expect(lines("events.jsonl").length).toBe(0);
	});

	test("POST /submit stores the pack id and refuses an unknown pack", async () => {
		const ok = await post("/submit", JSON.stringify({ email: "a@b.co", consent: true, session: "s4", pack: "contractor" }));
		expect(ok.status).toBe(200);
		expect(JSON.parse(lines("submissions.jsonl")[0]).pack).toBe("contractor");
		const bad = await post("/submit", JSON.stringify({ email: "c@d.co", consent: true, session: "s5", pack: "plumber" }));
		expect(bad.status).toBe(400);
		expect(lines("submissions.jsonl").length).toBe(1);
	});
});

describe("POST /scan", () => {
	let site: ReturnType<typeof Bun.serve>;
	let siteHits: string[];
	const scan = (body: unknown, headers: Record<string, string> = { "content-type": "application/json" }) => fetch(url("/scan"), { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers });
	const local = (path = "/") => `http://127.0.0.1:${site.port}${path}`;

	beforeEach(() => {
		siteHits = [];
		delete process.env.SCAN_ALLOW_LOOPBACK;
		site = Bun.serve({
			port: 0,
			hostname: "127.0.0.1",
			fetch: (req) => {
				const p = new URL(req.url).pathname;
				siteHits.push(p);
				if (p === "/") return new Response('<title>Local Cafe</title><h1>Welcome</h1><a href="/menu">Menu</a><p>Latte $4.50, call (555) 010-2030</p><script>window.secret = 1</script>', { headers: { "content-type": "text/html" } });
				if (p === "/menu") return new Response("<title>Menu</title><form action='/order' method='post'><input name='qty'></form>", { headers: { "content-type": "text/html" } });
				return new Response("nope", { status: 404 });
			},
		});
	});

	afterEach(() => {
		site.stop(true);
		delete process.env.SCAN_ALLOW_LOOPBACK;
	});

	test("POST /scan returns findings for a local site", async () => {
		process.env.SCAN_ALLOW_LOOPBACK = "1";
		const res = await scan({ url: local() });
		expect(res.status).toBe(200);
		const text = await res.text();
		const result = JSON.parse(text);
		expect(result.ok).toBe(true);
		expect(result.pages.map((p: { title: string }) => p.title)).toEqual(["Local Cafe", "Menu"]);
		const findings = buildFindings(result.pages, result.headers);
		expect(findings.find((f) => f.id === "title")?.value).toBe("Local Cafe");
		expect(findings.find((f) => f.id === "price")?.value).toBe("$4.50");
		expect(findings.find((f) => f.id === "form-1-0")?.value).toContain("qty");
		for (const raw of ["<title>", "<script", "window.secret", "<h1>"]) expect(text.includes(raw)).toBe(false);
	});

	test("POST /scan with a bad URL returns 400", async () => {
		for (const body of [{}, { url: 5 }, { url: "" }, { url: "not a url" }, { url: "ftp://example.com/" }, { url: "file:///etc/passwd" }, { url: "javascript:alert(1)" }, { url: "x".repeat(3000) }, [1], "nope"]) {
			const label = JSON.stringify(body).slice(0, 30);
			expect([label, (await scan(body)).status]).toEqual([label, 400]);
		}
		expect(siteHits).toEqual([]);
	});

	test("POST /scan without loopback allowed returns an error result for a loopback URL", async () => {
		for (const target of [local(), `http://localhost:${site.port}/`, `http://[::1]:${site.port}/`, `http://2130706433:${site.port}/`, "http://169.254.169.254/latest/meta-data/", "http://10.0.0.1/"]) {
			const res = await scan({ url: target });
			expect([target, res.status]).toEqual([target, 200]);
			const body = await res.json();
			expect([target, body.ok]).toEqual([target, false]);
			expect(typeof body.error).toBe("string");
		}
		expect(siteHits).toEqual([]);
	});

	test("POST /scan never lets the request switch loopback on", async () => {
		const res = await scan({ url: local(), allowLoopback: true, opts: { allowLoopback: true }, SCAN_ALLOW_LOOPBACK: "1" });
		expect((await res.json()).ok).toBe(false);
		expect(siteHits).toEqual([]);
	});

	test("POST /scan returns 429 after the rate limit", async () => {
		const statuses: number[] = [];
		for (let i = 0; i < 12; i++) statuses.push((await scan({ url: "nope" })).status);
		expect(statuses).toEqual([400, 400, 400, 400, 400, 400, 400, 400, 400, 400, 429, 429]);
		expect((await scan({ url: "nope" })).headers.get("retry-after")).toBe("60");
	});

	test("POST /scan refuses other content types, cross-origin requests, other methods, and oversize bodies", async () => {
		process.env.SCAN_ALLOW_LOOPBACK = "1";
		const good = JSON.stringify({ url: local() });
		expect((await scan(good, { "content-type": "text/plain" })).status).toBe(415);
		expect((await scan(good, { "content-type": "application/json", origin: "http://evil.example" })).status).toBe(403);
		expect((await scan(good, { "content-type": "application/json", origin: `http://localhost:${server.port}` })).status).toBe(200);
		expect((await fetch(url("/scan"))).status).toBe(405);
		expect((await scan({ url: "http://a.example/" + "x".repeat(25000) })).status).toBe(413);
	});
});

