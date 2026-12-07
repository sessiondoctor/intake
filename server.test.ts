import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { connect } from "node:net";
import { join } from "node:path";
import { startServer } from "./server";
import { CONSENT_VERSION } from "./src/copy";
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
		const res = await post("/submit", JSON.stringify({ email: "nope", consent: true, consentVersion: CONSENT_VERSION, session: "s1" }));
		expect(res.status).toBe(400);
		expect(lines("submissions.jsonl").length).toBe(0);
	});

	test("POST /submit with consent writes one line", async () => {
		const body = { email: "Owner@Example.com", consent: true, consentVersion: CONSENT_VERSION, session: "s1", profile: { name: "Joe" }, rules: [{ id: "x" }] };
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

	test("POST /submit stores a trimmed ownerName and refuses a bad one", async () => {
		const base = { email: "a@b.co", consent: true, consentVersion: CONSENT_VERSION, session: "s1" };
		expect((await post("/submit", JSON.stringify({ ...base, ownerName: "  Joe Owner  " }))).status).toBe(200);
		expect(JSON.parse(lines("submissions.jsonl")[0]).ownerName).toBe("Joe Owner");
		for (const [i, bad] of [5, "", "   ", "x".repeat(201), ["a"]].entries()) {
			const res = await post("/submit", JSON.stringify({ ...base, email: `b${i}@b.co`, ownerName: bad }));
			expect(res.status).toBe(400);
			expect((await res.json()).error).toBe("invalid owner name");
		}
		expect(lines("submissions.jsonl").length).toBe(1);
	});

	test("a second submit with the same email and session is ignored", async () => {
		const body = JSON.stringify({ email: "a@b.co", consent: true, consentVersion: CONSENT_VERSION, session: "s1" });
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
		const ok = await post("/submit", JSON.stringify({ email: "a@b.co", consent: true, consentVersion: CONSENT_VERSION, session: "s4", pack: "contractor" }));
		expect(ok.status).toBe(200);
		expect(JSON.parse(lines("submissions.jsonl")[0]).pack).toBe("contractor");
		const bad = await post("/submit", JSON.stringify({ email: "c@d.co", consent: true, consentVersion: CONSENT_VERSION, session: "s5", pack: "plumber" }));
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

// Raw requests, so the Host header can be anything (fetch will not send a forged one).
const rawStatus = (port: number, method: string, path: string, headers: Record<string, string>, body = ""): Promise<number> =>
	new Promise((resolve, reject) => {
		const socket = connect(port, "127.0.0.1", () => {
			const head = [`${method} ${path} HTTP/1.1`, ...Object.entries({ connection: "close", "content-length": String(Buffer.byteLength(body)), ...headers }).map(([k, v]) => `${k}: ${v}`)];
			socket.write(head.join("\r\n") + "\r\n\r\n" + body);
		});
		let data = "";
		socket.on("data", (d) => (data += d));
		socket.on("close", () => resolve(Number(data.split(" ")[1])));
		socket.on("error", reject);
	});

describe("request guards (Host and Origin)", () => {
	const JSON_TYPE = { "content-type": "application/json" };
	const event = JSON.stringify({ type: "started", session: "s1" });
	const submit = JSON.stringify({ email: "a@b.co", consent: true, consentVersion: CONSENT_VERSION, session: "s1" });
	const scanBody = JSON.stringify({ url: "nope" });
	const routes = (): [string, string, string][] => [
		["POST", "/event", event],
		["POST", "/submit", submit],
		["POST", "/scan", scanBody],
		["GET", "/", ""],
	];

	test("a hostile Host header gets 403 on every route and nothing is written", async () => {
		for (const host of ["evil.example", `evil.example:${server.port}`, `localhost.evil.example:${server.port}`, `localhost:${server.port + 1}`, "localhost", "", "127.0.0.1:1"]) {
			for (const [method, path, body] of routes()) {
				const status = await rawStatus(server.port, method, path, { host, ...JSON_TYPE }, body);
				expect([host, method, path, status]).toEqual([host, method, path, 403]);
			}
		}
		expect(lines("events.jsonl").length).toBe(0);
		expect(lines("submissions.jsonl").length).toBe(0);
	});

	test("a foreign, null, or unparsable Origin gets 403 on every route", async () => {
		const host = `localhost:${server.port}`;
		for (const origin of ["http://evil.example", "null", "ht!tp://x", "", "http://localhost:" + (server.port + 1), "http://localhost.evil.example:" + server.port, "https://localhost:" + server.port + ".evil.example", "file://"]) {
			for (const [method, path, body] of routes()) {
				const status = await rawStatus(server.port, method, path, { host, origin, ...JSON_TYPE }, body);
				expect([origin, method, path, status]).toEqual([origin, method, path, 403]);
			}
		}
		expect(lines("events.jsonl").length).toBe(0);
		expect(lines("submissions.jsonl").length).toBe(0);
	});

	test("localhost, 127.0.0.1, and [::1] requests work without an Origin and with a matching Origin", async () => {
		for (const name of ["localhost", "127.0.0.1", "[::1]"]) {
			const host = `${name}:${server.port}`;
			expect([name, await rawStatus(server.port, "GET", "/", { host })]).toEqual([name, 200]);
			expect([name, await rawStatus(server.port, "POST", "/event", { host, ...JSON_TYPE }, event)]).toEqual([name, 204]);
			expect([name, await rawStatus(server.port, "POST", "/event", { host, origin: `http://${host}`, ...JSON_TYPE }, event)]).toEqual([name, 204]);
			expect([name, await rawStatus(server.port, "POST", "/scan", { host, origin: `http://${host}`, ...JSON_TYPE }, scanBody)]).toEqual([name, 400]);
		}
		expect((await fetch(url("/"))).status).toBe(200);
		expect((await post("/event", event)).status).toBe(204);
	});

	test("ALLOWED_HOSTS adds exact host names and nothing else", async () => {
		process.env.ALLOWED_HOSTS = "Intake.Example.com, other.example:8443";
		const extra = startServer({ port: 0, dataDir: dir, staticDir });
		delete process.env.ALLOWED_HOSTS;
		try {
			expect(await rawStatus(extra.port, "GET", "/", { host: "intake.example.com" })).toBe(200);
			expect(await rawStatus(extra.port, "GET", "/", { host: "other.example:8443", origin: "https://other.example:8443" })).toBe(200);
			expect(await rawStatus(extra.port, "GET", "/", { host: "intake.example.com.evil.example" })).toBe(403);
			expect(await rawStatus(extra.port, "GET", "/", { host: "other.example" })).toBe(403);
			expect(await rawStatus(extra.port, "GET", "/", { host: "intake.example.com", origin: "https://evil.example" })).toBe(403);
		} finally {
			extra.stop();
		}
	});
});

describe("ORIGIN_SCHEME", () => {
	test("an Origin with another scheme is refused, the right scheme passes", async () => {
		process.env.ALLOWED_HOSTS = "intake.example.com";
		process.env.ORIGIN_SCHEME = "https";
		const srv = startServer({ port: 0, dataDir: dir, staticDir });
		delete process.env.ALLOWED_HOSTS;
		delete process.env.ORIGIN_SCHEME;
		try {
			expect(await rawStatus(srv.port, "GET", "/", { host: "intake.example.com", origin: "https://intake.example.com" })).toBe(200);
			expect(await rawStatus(srv.port, "GET", "/", { host: "intake.example.com", origin: "http://intake.example.com" })).toBe(403);
		} finally {
			srv.stop();
		}
	});
});

describe("scan limits (clients, proxy header, concurrency, global cap)", () => {
	const scanAs = (headers: Record<string, string>, body = { url: "nope" }) => fetch(url("/scan"), { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });

	afterEach(() => {
		delete process.env.TRUST_PROXY;
		delete process.env.SCAN_ALLOW_LOOPBACK;
	});

	test("a forged X-Forwarded-For is ignored unless TRUST_PROXY=1", async () => {
		const statuses: number[] = [];
		for (let i = 0; i < 12; i++) statuses.push((await scanAs({ "x-forwarded-for": `198.51.100.${i}` })).status);
		expect(statuses.slice(0, 10)).toEqual(Array(10).fill(400));
		expect(statuses.slice(10)).toEqual([429, 429]);
	});

	test("with TRUST_PROXY=1 the forwarded client is counted, and a forged leftmost entry does not help", async () => {
		process.env.TRUST_PROXY = "1";
		const distinct: number[] = [];
		for (let i = 0; i < 12; i++) distinct.push((await scanAs({ "x-forwarded-for": `198.51.100.${i}` })).status);
		expect(distinct.every((s) => s === 400)).toBe(true);
		const same: number[] = [];
		for (let i = 0; i < 12; i++) same.push((await scanAs({ "x-forwarded-for": `1.1.1.${i}, 203.0.113.7` })).status);
		expect(same.slice(0, 10).every((s) => s === 400)).toBe(true);
		expect(same.slice(10)).toEqual([429, 429]);
	});

	test("many addresses in one IPv6 /64 behind a trusted proxy count as one client", async () => {
		process.env.TRUST_PROXY = "1";
		const statuses: number[] = [];
		for (let i = 0; i < 12; i++) statuses.push((await scanAs({ "x-forwarded-for": `2001:db8:1:2:${i.toString(16)}::${i.toString(16)}` })).status);
		expect(statuses.slice(0, 10).every((s) => s === 400)).toBe(true);
		expect(statuses.slice(10)).toEqual([429, 429]);
	});

	test("the concurrency cap answers 503 when too many scans run at once", async () => {
		process.env.SCAN_ALLOW_LOOPBACK = "1";
		const slow = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async () => (await Bun.sleep(600), new Response("<title>Slow</title>", { headers: { "content-type": "text/html" } })) });
		try {
			const results = await Promise.all(Array.from({ length: 6 }, () => scanAs({}, { url: `http://127.0.0.1:${slow.port}/` })));
			const statuses = results.map((r) => r.status).sort();
			expect(statuses).toEqual([200, 200, 200, 200, 503, 503]);
			const refused = results.find((r) => r.status === 503)!;
			expect(refused.headers.get("retry-after")).toBe("10");
			expect((await scanAs({}, { url: `http://127.0.0.1:${slow.port}/` })).status).toBe(200);
		} finally {
			slow.stop(true);
		}
	});

	test("the global per-minute cap answers 503 whatever the client", async () => {
		process.env.TRUST_PROXY = "1";
		const statuses: number[] = [];
		for (let i = 0; i < 62; i++) statuses.push((await scanAs({ "x-forwarded-for": `198.51.100.${i}` })).status);
		expect(statuses.slice(0, 60).every((s) => s === 400)).toBe(true);
		expect(statuses.slice(60)).toEqual([503, 503]);
	});
});

describe("scan slot reservation", () => {
	afterEach(() => {
		delete process.env.SCAN_ALLOW_LOOPBACK;
	});

	test("no more than the cap run at once even when the bodies arrive slowly, extra requests get 503, and the counter returns to zero", async () => {
		process.env.SCAN_ALLOW_LOOPBACK = "1";
		let running = 0;
		let peak = 0;
		const slow = Bun.serve({
			port: 0,
			hostname: "127.0.0.1",
			fetch: async (req) => {
				if (new URL(req.url).pathname === "/") {
					running++;
					peak = Math.max(peak, running);
					await Bun.sleep(500);
					running--;
				}
				return new Response("<title>Slow</title>", { headers: { "content-type": "text/html" } });
			},
		});
		try {
			const body = JSON.stringify({ url: `http://127.0.0.1:${slow.port}/` });
			const fire = () => fetch(url("/scan"), { method: "POST", body, headers: { "content-type": "application/json" } });
			// headers first, body 250 ms later: every request passes the slot check before any body is read
			const late = Array.from(
				{ length: 8 },
				() =>
					new Promise<{ status: number }>((resolve, reject) => {
						const socket = connect(server.port, "127.0.0.1", () => {
							socket.write(`POST /scan HTTP/1.1\r\nhost: localhost:${server.port}\r\nconnection: close\r\ncontent-type: application/json\r\ncontent-length: ${Buffer.byteLength(body)}\r\n\r\n`);
							setTimeout(() => socket.write(body), 250);
						});
						let data = "";
						socket.on("data", (d) => (data += d));
						socket.on("close", () => resolve({ status: Number(data.split(" ")[1]) }));
						socket.on("error", reject);
					}),
			);
			const statuses = (await Promise.all(late)).map((r) => r.status).sort();
			expect(statuses.filter((s) => s === 200).length).toBe(4);
			expect(statuses.filter((s) => s === 503).length).toBe(4);
			expect(peak).toBeLessThanOrEqual(4);
			expect((await fire()).status).toBe(200);
		} finally {
			slow.stop(true);
		}
	});

	test("the slot is given back on every early exit (bad type, bad JSON, bad URL, oversize, failed scan)", async () => {
		const send = (body: string, type = "application/json") => fetch(url("/scan"), { method: "POST", body, headers: { "content-type": type } });
		const statuses: number[] = [];
		for (let i = 0; i < 2; i++) {
			statuses.push((await send("{}", "text/plain")).status, (await send("{nope")).status, (await send(JSON.stringify({ url: "nope" }))).status, (await send(JSON.stringify({ url: "http://a.example/" + "x".repeat(25000) }))).status);
		}
		expect(statuses).toEqual([415, 400, 400, 413, 415, 400, 400, 413]);
		// 12 early exits would have used up a cap of 4 if slots leaked; the global per-minute cap (60) is not reached, the per-client cap (10) is, so check on a fresh server
		const fresh = startServer({ port: 0, dataDir: dir, staticDir });
		try {
			for (let i = 0; i < 9; i++) expect((await fetch(`http://localhost:${fresh.port}/scan`, { method: "POST", body: "{nope", headers: { "content-type": "application/json" } })).status).toBe(400);
			const ok = await fetch(`http://localhost:${fresh.port}/scan`, { method: "POST", body: JSON.stringify({ url: "http://127.0.0.1:1/" }), headers: { "content-type": "application/json" } });
			expect(ok.status).toBe(200);
		} finally {
			fresh.stop();
		}
	});
});

describe("slow bodies (deadline, no scan slot held)", () => {
	afterEach(() => {
		delete process.env.SCAN_ALLOW_LOOPBACK;
	});

	// Sends the headers now and the body after delayMs (never, when delayMs is null). Resolves with the status line code, or 0 if the server closed first.
	const slowPost = (port: number, body: string, delayMs: number | null, extra = ""): Promise<{ status: number; closed: boolean; socket: ReturnType<typeof connect> }> =>
		new Promise((resolve, reject) => {
			const socket = connect(port, "127.0.0.1", () => {
				socket.write(`POST /scan HTTP/1.1\r\nhost: localhost:${port}\r\ncontent-type: application/json\r\n${extra}content-length: ${Buffer.byteLength(body)}\r\n\r\n`);
				if (delayMs !== null) setTimeout(() => socket.writable && socket.write(body), delayMs);
			});
			let data = "";
			// a refusal that leaves the body unread keeps the connection open, so the first response line is enough
			socket.on("data", (d) => {
				data += d;
				if (data.includes("\r\n\r\n")) resolve({ status: Number(data.split(" ")[1]) || 0, closed: false, socket });
			});
			socket.on("close", () => resolve({ status: Number(data.split(" ")[1]) || 0, closed: true, socket }));
			socket.on("error", () => undefined);
			if (delayMs === null) setTimeout(() => resolve({ status: 0, closed: false, socket }), 50);
		});

	const localSite = () => Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("<title>Fast</title>", { headers: { "content-type": "text/html" } }) });

	test("(a) four connections that send headers and then stall never prevent a normal scan from returning 200", async () => {
		process.env.SCAN_ALLOW_LOOPBACK = "1";
		const site = localSite();
		const s = startServer({ port: 0, dataDir: dir, staticDir, bodyDeadlineMs: 2000 });
		const body = JSON.stringify({ url: `http://127.0.0.1:${site.port}/` });
		const stalled = await Promise.all(Array.from({ length: 6 }, () => slowPost(s.port, body, null)));
		try {
			const res = await fetch(`http://localhost:${s.port}/scan`, { method: "POST", body, headers: { "content-type": "application/json" } });
			expect(res.status).toBe(200);
			expect((await res.json()).ok).toBe(true);
		} finally {
			for (const c of stalled) c.socket.destroy();
			s.stop();
			site.stop(true);
		}
	});

	test("(b) a body that arrives slower than the deadline gets 408 with the connection closed and does not consume a slot", async () => {
		process.env.SCAN_ALLOW_LOOPBACK = "1";
		const site = localSite();
		const s = startServer({ port: 0, dataDir: dir, staticDir, bodyDeadlineMs: 300 });
		const body = JSON.stringify({ url: `http://127.0.0.1:${site.port}/` });
		try {
			const started = performance.now();
			const slow = await slowPost(s.port, body, 1500);
			expect(slow.status).toBe(408);
			await Bun.sleep(200);
			expect(slow.socket.destroyed).toBe(true);
			expect(performance.now() - started).toBeLessThan(1400);
			// more stalled bodies than the scan cap, all timed out: every slot is free afterwards
			const many = await Promise.all(Array.from({ length: 6 }, () => slowPost(s.port, body, 1500)));
			expect(many.map((m) => m.status)).toEqual([408, 408, 408, 408, 408, 408]);
			const ok = await fetch(`http://localhost:${s.port}/scan`, { method: "POST", body, headers: { "content-type": "application/json" } });
			expect(ok.status).toBe(200);
		} finally {
			s.stop();
			site.stop(true);
		}
	});

	test("a slow body on /event and /submit also gets 408", async () => {
		const s = startServer({ port: 0, dataDir: dir, staticDir, bodyDeadlineMs: 300 });
		try {
			for (const path of ["/event", "/submit"]) {
				const status = await new Promise<number>((resolve) => {
					const socket = connect(s.port, "127.0.0.1", () => socket.write(`POST ${path} HTTP/1.1\r\nhost: localhost:${s.port}\r\ncontent-type: application/json\r\ncontent-length: 50\r\n\r\n{`));
					let data = "";
					socket.on("data", (d) => (data += d));
					socket.on("close", () => resolve(Number(data.split(" ")[1])));
					socket.on("error", () => undefined);
				});
				expect([path, status]).toEqual([path, 408]);
			}
		} finally {
			s.stop();
		}
	});

	test("more stalled body reads than the body-read cap get 503 and free up again", async () => {
		process.env.TRUST_PROXY = "1";
		const s = startServer({ port: 0, dataDir: dir, staticDir, bodyDeadlineMs: 800 });
		try {
			const calls = Array.from({ length: 20 }, (_, i) => slowPost(s.port, JSON.stringify({ url: "http://a.example/" }), 2000, `x-forwarded-for: 198.51.100.${i}\r\n`));
			const results = await Promise.all(calls);
			for (const r of results) r.socket.destroy();
			const statuses = results.map((c) => c.status);
			expect(statuses.filter((x) => x === 408).length).toBe(16);
			expect(statuses.filter((x) => x === 503).length).toBe(4);
			const ok = await fetch(`http://localhost:${s.port}/scan`, { method: "POST", body: JSON.stringify({ url: "nope" }), headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.1" } });
			expect(ok.status).toBe(400);
		} finally {
			delete process.env.TRUST_PROXY;
			s.stop();
		}
	});
});

