import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../server";
import { startApi, type TestApi } from "../test-support/api";
import { CONSENT_VERSION } from "./copy";
import { submissionId } from "./logic/validate";
import { buildOnboardBody, callOnboard, handoffConfig, readOnboarded, readServiceKey, type SubmissionRow } from "./onboard";

const rules = [{ id: "price_change", text: "Ask before price changes", status: "confirmed", params: { pct: 15 } }];
const row = (over: Partial<SubmissionRow> = {}): SubmissionRow => ({ email: "maria@example.com", ownerName: "Maria Lopez", consentVersion: CONSENT_VERSION, session: "s1", pack: "restaurant", profile: { name: "Sunrise Cafe", kind: "cafe" }, rules, ...over });

describe("buildOnboardBody", () => {
	test("maps a complete row and has no operator", () => {
		const b = buildOnboardBody(row());
		expect(b).toEqual({ submission_id: submissionId("s1", "maria@example.com"), business_name: "Sunrise Cafe", pack_id: "restaurant", owner_name: "Maria Lopez", owner_email: "maria@example.com", consent_version: CONSENT_VERSION, profile: { name: "Sunrise Cafe", kind: "cafe" }, rules });
		expect(b).not.toHaveProperty("operator");
	});
	test("owner name falls back to the email local part", () => {
		expect(buildOnboardBody(row({ ownerName: undefined }))?.owner_name).toBe("maria");
	});
	test("business name is bounded", () => {
		expect(buildOnboardBody(row({ profile: { name: "x".repeat(500) } }))?.business_name.length).toBeLessThanOrEqual(200);
	});
	test("null without a profile name, with no profile or with an unknown pack", () => {
		expect(buildOnboardBody(row({ profile: null }))).toBeNull();
		expect(buildOnboardBody(row({ profile: { kind: "cafe" } }))).toBeNull();
		expect(buildOnboardBody(row({ pack: "bakery" }))).toBeNull();
		expect(buildOnboardBody(row({ rules: null }))?.rules).toEqual([]);
	});
});

describe("handoffConfig and readServiceKey", () => {
	test("both variables are needed", () => {
		expect(handoffConfig({})).toBeNull();
		expect(handoffConfig({ SESSIONDOCTOR_API_URL: "http://x" })).toBeNull();
		expect(handoffConfig({ SESSIONDOCTOR_SERVICE_KEY_FILE: "k" })).toBeNull();
		expect(handoffConfig({ SESSIONDOCTOR_API_URL: "http://x", SESSIONDOCTOR_SERVICE_KEY_FILE: "k" })).toEqual({ apiUrl: "http://x", keyFile: "k" });
	});
	test("reads service_key, and null on any failure", () => {
		const dir = mkdtempSync(join(tmpdir(), "intake-k-"));
		writeFileSync(join(dir, "ok.json"), JSON.stringify({ name: "intake", service_key: "hks_abc" }));
		writeFileSync(join(dir, "bad.json"), "not json");
		writeFileSync(join(dir, "none.json"), JSON.stringify({ name: "intake" }));
		expect(readServiceKey(join(dir, "ok.json"))).toBe("hks_abc");
		expect(readServiceKey(join(dir, "bad.json"))).toBeNull();
		expect(readServiceKey(join(dir, "none.json"))).toBeNull();
		expect(readServiceKey(join(dir, "missing.json"))).toBeNull();
		rmSync(dir, { recursive: true, force: true });
	});
});

describe("the handoff against a real control plane", () => {
	let api: TestApi;
	let dir: string;
	let staticDir: string;
	let server: ReturnType<typeof startServer>;
	let logs: string[];
	const realError = console.error;
	const start = (over: { apiUrl?: string; keyFile?: string } = {}) => {
		server = startServer({ port: 0, dataDir: dir, staticDir, handoff: { apiUrl: over.apiUrl ?? api.url, keyFile: over.keyFile ?? api.keyFile } });
	};
	const submit = (body: Record<string, unknown>) => fetch(`http://localhost:${server.port}/submit`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "maria@example.com", consent: true, consentVersion: CONSENT_VERSION, session: "s1", pack: "restaurant", profile: { name: "Sunrise Cafe" }, rules, ...body }) });
	const onboarded = () => (existsSync(join(dir, "onboarded.jsonl")) ? readFileSync(join(dir, "onboarded.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
	beforeEach(async () => {
		api = await startApi();
		dir = mkdtempSync(join(tmpdir(), "intake-data-"));
		staticDir = mkdtempSync(join(tmpdir(), "intake-static-"));
		writeFileSync(join(staticDir, "index.html"), "<h1>hi</h1>");
		logs = [];
		console.error = (...a: unknown[]) => void logs.push(a.join(" "));
	});
	afterEach(() => {
		console.error = realError;
		server.stop();
		api.stop();
		rmSync(dir, { recursive: true, force: true });
		rmSync(staticDir, { recursive: true, force: true });
	});

	test("a complete submission creates the tenant and records done", async () => {
		start();
		expect((await submit({ ownerName: "Maria Lopez" })).status).toBe(200);
		await server.idle();
		expect(api.tenants().map((t) => t.business_name)).toEqual(["Sunrise Cafe"]);
		expect(onboarded()).toMatchObject([{ submission_id: submissionId("s1", "maria@example.com"), status: "done" }]);
		expect(api.mails.map((m) => m.to)).toEqual(["maria@example.com"]);
	});
	test("an identical second submit makes no second tenant and no second mail", async () => {
		start();
		await submit({});
		await server.idle();
		await submit({});
		await server.idle();
		expect(api.tenants().length).toBe(1);
		expect(api.mails.length).toBe(1);
		expect(onboarded().length).toBe(1);
	});
	test("no profile records skipped and calls nothing", async () => {
		start();
		await submit({ profile: null });
		await server.idle();
		expect(onboarded()).toMatchObject([{ status: "skipped" }]);
		expect(api.tenants().length).toBe(0);
	});
	test("an owner email already in use records failed with the code", async () => {
		start();
		await submit({});
		await server.idle();
		await submit({ session: "s2" });
		await server.idle();
		expect(onboarded()[1]).toMatchObject({ status: "failed", code: "conflict" });
	});
	test("an API that is down records nothing and the visitor still gets received", async () => {
		start({ apiUrl: "http://127.0.0.1:1" });
		const res = await submit({});
		expect(res.status).toBe(200);
		await server.idle();
		expect(onboarded()).toEqual([]);
		expect(lines(join(dir, "submissions.jsonl")).length).toBe(1);
	});
	test("a missing key file skips the handoff and logs one line", async () => {
		start({ keyFile: join(dir, "missing.json") });
		expect((await submit({})).status).toBe(200);
		await submit({ session: "s9", email: "other@example.com" });
		await server.idle();
		expect(api.tenants().length).toBe(0);
		expect(logs.filter((l) => l.includes("service key")).length).toBe(1);
	});
	test("no log line holds the email or the key", async () => {
		start({ apiUrl: "http://127.0.0.1:1" });
		await submit({});
		await server.idle();
		const key = JSON.parse(readFileSync(api.keyFile, "utf8")).service_key as string;
		for (const l of logs) {
			expect(l).not.toContain("maria@example.com");
			expect(l).not.toContain(key);
		}
	});
	test("callOnboard sorts permanent from transient", async () => {
		const body = buildOnboardBody(row())!;
		const key = JSON.parse(readFileSync(api.keyFile, "utf8")).service_key as string;
		expect(await callOnboard({ apiUrl: api.url, serviceKey: key }, body)).toMatchObject({ ok: true, duplicate: false });
		expect(await callOnboard({ apiUrl: api.url, serviceKey: key }, body)).toMatchObject({ ok: true, duplicate: true });
		expect(await callOnboard({ apiUrl: api.url, serviceKey: "hks_wrong" }, body)).toEqual({ ok: false, permanent: false, code: "unauthenticated" });
		expect(await callOnboard({ apiUrl: api.url, serviceKey: key }, { ...body, submission_id: "!!" })).toMatchObject({ ok: false, permanent: true });
		expect(await callOnboard({ apiUrl: "http://127.0.0.1:1", serviceKey: key }, body)).toEqual({ ok: false, permanent: false, code: "unreachable" });
	});
	test("readOnboarded maps ids to status", async () => {
		start();
		await submit({});
		await server.idle();
		expect(readOnboarded(dir).get(submissionId("s1", "maria@example.com"))).toBe("done");
	});
});

const lines = (file: string): string[] => readFileSync(file, "utf8").split("\n").filter(Boolean);

describe("profile bounds match the control plane", () => {
	test("long profile text is cut to the API limits so the body is never refused for length", () => {
		const b = buildOnboardBody(row({ profile: { name: "n".repeat(300), kind: "k".repeat(900), summary: "s".repeat(2000), weekly: ["w".repeat(300)], neverList: Array.from({ length: 50 }, () => "z".repeat(300)) } }));
		const p = b?.profile as { name: string; kind: string; summary: string; weekly: string[]; neverList: string[] };
		expect(p.name.length).toBe(300);
		expect(p.kind.length).toBe(500);
		expect(p.summary.length).toBe(500);
		expect(p.weekly[0].length).toBe(200);
		expect(p.neverList.every((x) => x.length === 200)).toBe(true);
	});
	test("a 600-character summary is accepted by the real control plane", async () => {
		const api = await startApi();
		try {
			const key = JSON.parse(readFileSync(api.keyFile, "utf8")).service_key as string;
			const body = buildOnboardBody(row({ profile: { name: "Sunrise Cafe", summary: "s".repeat(600), weekly: ["w".repeat(250)] } }))!;
			expect(await callOnboard({ apiUrl: api.url, serviceKey: key }, body)).toMatchObject({ ok: true });
		} finally {
			api.stop();
		}
	});
});
