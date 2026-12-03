import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "./server";
import { CONSENT_VERSION } from "./src/copy";

let dir: string;
let staticDir: string;
let server: ReturnType<typeof startServer>;
const url = (p: string) => `http://localhost:${server.port}${p}`;
const JSON_TYPE = { "content-type": "application/json" };
const post = (p: string, body: unknown, headers: Record<string, string> = JSON_TYPE) => fetch(url(p), { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers });
const lines = (file: string) => (existsSync(join(dir, file)) ? readFileSync(join(dir, file), "utf8").split("\n").filter((l) => l !== "") : []);
const submitBody = (over: Record<string, unknown> = {}) => ({ email: "a@b.co", consent: true, consentVersion: CONSENT_VERSION, session: "s1", ...over });

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "intake-review-data-"));
	staticDir = mkdtempSync(join(tmpdir(), "intake-review-static-"));
	writeFileSync(join(staticDir, "index.html"), "<h1>hello</h1>");
	mkdirSync(join(staticDir, "assets"));
	writeFileSync(join(staticDir, "assets", "a.js"), "console.log(1)");
	writeFileSync(join(staticDir, "empty.txt"), "");
	server = startServer({ port: 0, dataDir: dir, staticDir });
});

afterEach(() => {
	server.stop();
	rmSync(dir, { recursive: true, force: true });
	rmSync(staticDir, { recursive: true, force: true });
});

describe("D3: static files", () => {
	test("a directory is a plain 404 JSON answer, not Bun's development error page", async () => {
		for (const p of ["/assets", "/assets/", "/assets/.", "/%61ssets"]) {
			const res = await fetch(url(p));
			const text = await res.text();
			expect([p, res.status]).toEqual([p, 404]);
			expect(res.headers.get("content-type")).toContain("application/json");
			expect(JSON.parse(text)).toEqual({ error: "not found" });
			expect(text.includes(process.cwd())).toBe(false);
			expect(text.includes("EISDIR")).toBe(false);
		}
	});

	test("files still work, empty files and stream names are 404", async () => {
		expect(await (await fetch(url("/assets/a.js"))).text()).toBe("console.log(1)");
		expect((await fetch(url("/empty.txt"))).status).toBe(404);
		expect((await fetch(url("/index.html::$DATA"))).status).toBe(404);
		expect((await fetch(url("/missing"))).status).toBe(404);
	});
});

describe("D4: /event and /submit limits", () => {
	test("events are limited per client (429 after 120 a minute) and refused events are not written", async () => {
		const statuses: number[] = [];
		for (let i = 0; i < 122; i++) statuses.push((await post("/event", { type: "started", session: "s1" })).status);
		expect(statuses.slice(0, 120).every((s) => s === 204)).toBe(true);
		expect(statuses.slice(120)).toEqual([429, 429]);
		expect(lines("events.jsonl").length).toBe(120);
		expect((await post("/event", { type: "started", session: "s1" })).headers.get("retry-after")).toBe("60");
	});

	test("submissions are limited per client (429 after 10 a minute)", async () => {
		const statuses: number[] = [];
		for (let i = 0; i < 12; i++) statuses.push((await post("/submit", submitBody({ email: `p${i}@b.co` }))).status);
		expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
		expect(statuses.slice(10)).toEqual([429, 429]);
		expect(lines("submissions.jsonl").length).toBe(10);
	});

	test("a file at its size cap refuses further rows with a clear 507 and does not grow", async () => {
		server.stop();
		server = startServer({ port: 0, dataDir: dir, staticDir, maxFileBytes: 1500 });
		let refused: Response | undefined;
		let accepted = 0;
		for (let i = 0; i < 60 && !refused; i++) {
			const res = await post("/event", { type: "started", session: "s" + i });
			if (res.status === 204) accepted++;
			else refused = res;
		}
		expect(refused?.status).toBe(507);
		expect((await refused!.json()).error).toContain("storage");
		expect(accepted).toBeGreaterThan(3);
		const size = statSync(join(dir, "events.jsonl")).size;
		expect(size).toBeLessThan(1500 + 200);
		await post("/event", { type: "started", session: "late" });
		expect(statSync(join(dir, "events.jsonl")).size).toBe(size);
		// the other file has its own budget
		expect((await post("/submit", submitBody())).status).toBe(200);
	});

	test("a repeated submission is still a duplicate after the server restarts", async () => {
		expect((await post("/submit", submitBody())).status).toBe(200);
		server.stop();
		server = startServer({ port: 0, dataDir: dir, staticDir });
		const again = await post("/submit", submitBody());
		expect(await again.json()).toEqual({ ok: true, duplicate: true });
		expect(lines("submissions.jsonl").length).toBe(1);
	});

	test("profile and rules must have the right shape and size, and stored text is cleaned", async () => {
		const bad: Record<string, unknown>[] = [
			{ profile: "x" },
			{ profile: { name: 5 } },
			{ profile: { weekly: Array(51).fill("a") } },
			{ rules: {} },
			{ rules: [{ id: 5 }] },
			{ rules: [{ id: "a", status: "weird" }] },
			{ rules: Array(101).fill({ id: "a" }) },
		];
		for (const [i, over] of bad.entries()) expect([i, (await post("/submit", submitBody({ email: `bad${i}@b.co`, ...over }))).status]).toEqual([i, 400]);
		expect(lines("submissions.jsonl").length).toBe(0);
		const ok = await post("/submit", submitBody({ profile: { name: "=Joe", summary: "x".repeat(5000), extra: "gone" }, rules: [{ id: "r1", text: "+Price", extra: 1 }] }));
		expect(ok.status).toBe(200);
		const row = JSON.parse(lines("submissions.jsonl")[0]);
		expect(row.profile).toEqual({ name: "Joe", summary: "x".repeat(2000) });
		expect(row.rules).toEqual([{ id: "r1", text: "Price" }]);
	});

	test("a session with U+2028, U+2029, spaces, or controls is refused, so a stored line never breaks", async () => {
		for (const session of ["a" + String.fromCharCode(0x2028) + "b", "a" + String.fromCharCode(0x2029) + "b", "a b", "a\nb", "x".repeat(101)]) {
			expect([session.length, (await post("/event", { type: "started", session })).status]).toEqual([session.length, 400]);
			expect([session.length, (await post("/submit", submitBody({ session }))).status]).toEqual([session.length, 400]);
		}
		expect(lines("events.jsonl").length).toBe(0);
		expect(lines("submissions.jsonl").length).toBe(0);
	});

	test("the at field is clamped to a sane time", async () => {
		await post("/event", { type: "started", session: "s1", at: 1e308 });
		await post("/event", { type: "started", session: "s1", at: -5 });
		await post("/event", { type: "started", session: "s1", at: "x" });
		await post("/event", { type: "started", session: "s1", at: 7 });
		const at = lines("events.jsonl").map((l) => JSON.parse(l).at as number);
		const now = Date.now();
		expect(at[0]).toBeLessThanOrEqual(now + 24 * 60 * 60 * 1000 + 1000);
		expect(at[0]).toBeGreaterThan(now);
		expect(at[1]).toBe(0);
		expect(Math.abs(at[2] - now)).toBeLessThan(5000);
		expect(at[3]).toBe(7);
	});
});

describe("C7: consent and email", () => {
	test("a submission must carry the current consent text version, which is stored with it", async () => {
		expect((await post("/submit", { email: "a@b.co", consent: true, session: "s1" })).status).toBe(400);
		expect((await post("/submit", submitBody({ consentVersion: "old" }))).status).toBe(400);
		expect((await post("/submit", submitBody())).status).toBe(200);
		expect(JSON.parse(lines("submissions.jsonl")[0]).consentVersion).toBe(CONSENT_VERSION);
	});

	test("an email that starts like a spreadsheet formula, or has odd characters, is refused", async () => {
		for (const email of ['=HYPERLINK("http://x")@evil.com', "+1@evil.com", "-a@evil.com", "a b@c.de", "a@b..co", "a\"b@c.de", "a@b.c"]) {
			expect([email, (await post("/submit", submitBody({ email }))).status]).toEqual([email, 400]);
		}
		expect(lines("submissions.jsonl").length).toBe(0);
		expect((await post("/submit", submitBody({ email: "First.Last+tag@Sub.Example.co.uk" }))).status).toBe(200);
		expect(JSON.parse(lines("submissions.jsonl")[0]).email).toBe("first.last+tag@sub.example.co.uk");
	});
});

describe("O1 and O2: headers and content type", () => {
	test("every kind of response carries the security headers", async () => {
		const responses = [await fetch(url("/")), await fetch(url("/missing")), await fetch(url("/assets")), await post("/event", { type: "started", session: "s1" }), await post("/event", "{nope"), await fetch(url("/event")), await post("/scan", { url: "nope" })];
		for (const res of responses) {
			expect(res.headers.get("content-security-policy")).toBe("default-src 'self'; frame-ancestors 'none'");
			expect(res.headers.get("x-content-type-options")).toBe("nosniff");
			expect(res.headers.get("referrer-policy")).toBe("no-referrer");
		}
	});

	test("/event and /submit require application/json and write nothing otherwise", async () => {
		for (const path of ["/event", "/submit"]) {
			const body = path === "/event" ? { type: "started", session: "s1" } : submitBody();
			for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"]) expect([path, type, (await post(path, body, { "content-type": type })).status]).toEqual([path, type, 415]);
			expect((await post(path, body, {})).status).toBe(415);
		}
		expect(lines("events.jsonl").length).toBe(0);
		expect(lines("submissions.jsonl").length).toBe(0);
		expect((await post("/event", { type: "started", session: "s1" }, { "content-type": "application/json; charset=utf-8" })).status).toBe(204);
	});
});

describe("favicon", () => {
	test("/favicon.ico is served as a small image, with the security headers, and is not a 404", async () => {
		const res = await fetch(url("/favicon.ico"));
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toBe("image/svg+xml");
		expect(res.headers.get("content-security-policy")).toBe("default-src 'self'; frame-ancestors 'none'");
		const body = await res.text();
		expect(body.startsWith("<svg")).toBe(true);
		expect(body.length).toBeLessThan(400);
		expect((await post("/favicon.ico", {})).status).toBe(405);
	});
});
