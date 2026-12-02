import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "./server";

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
