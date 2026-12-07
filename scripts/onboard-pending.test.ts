import { afterEach, beforeEach, expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONSENT_VERSION } from "../src/copy";
import { submissionId } from "../src/logic/validate";
import { readOnboarded, record } from "../src/onboard";
import { startApi, type TestApi } from "../test-support/api";

let api: TestApi;
let dir: string;
const rules = [{ id: "price_change", text: "Ask before price changes", status: "confirmed", params: { pct: 15 } }];
const addRow = (email: string, session: string, over: Record<string, unknown> = {}) => appendFileSync(join(dir, "submissions.jsonl"), `${JSON.stringify({ email, consent: true, consentVersion: CONSENT_VERSION, session, pack: "restaurant", at: 1, profile: { name: `Cafe ${session}` }, rules, ...over })}\n`);
const run = async (...args: string[]) => {
	const proc = Bun.spawn(["bun", join(import.meta.dir, "onboard-pending.ts"), "--data", dir, "--api-url", api.url, "--key-file", api.keyFile, ...args], { stdout: "pipe", stderr: "pipe" });
	const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	return { out, err, code: await proc.exited };
};
beforeEach(async () => {
	api = await startApi();
	dir = mkdtempSync(join(tmpdir(), "intake-retry-"));
});
afterEach(() => {
	api.stop();
	rmSync(dir, { recursive: true, force: true });
});

test("dry run counts, calls nothing and writes nothing", async () => {
	addRow("a@example.com", "s1");
	addRow("b@example.com", "s2");
	const { out, code } = await run();
	expect(code).toBe(0);
	expect(out).toContain("pending 2");
	expect(out).toContain("dry run");
	expect(api.tenants().length).toBe(0);
	expect(readOnboarded(dir).size).toBe(0);
});

test("--apply completes pending rows and leaves finished ones alone", async () => {
	addRow("a@example.com", "s1");
	addRow("b@example.com", "s2");
	addRow("c@example.com", "s3", { profile: null });
	addRow("d@example.com", "s4");
	record(dir, submissionId("s4", "d@example.com"), "failed", "conflict");
	const { out, code } = await run("--apply");
	expect(code).toBe(0);
	expect(api.tenants().map((t) => t.business_name).sort()).toEqual(["Cafe s1", "Cafe s2"]);
	const status = readOnboarded(dir);
	expect(status.get(submissionId("s1", "a@example.com"))).toBe("done");
	expect(status.get(submissionId("s3", "c@example.com"))).toBe("skipped");
	expect(status.get(submissionId("s4", "d@example.com"))).toBe("failed");
	expect(out).toContain("pending 3");
	expect((await run("--apply")).out).toContain("pending 0");
});

test("output and logs hold no email address", async () => {
	addRow("secret.person@example.com", "s1");
	const dry = await run();
	const live = await run("--apply");
	for (const text of [dry.out, dry.err, live.out, live.err]) expect(text).not.toContain("secret.person");
	expect(readFileSync(join(dir, "onboarded.jsonl"), "utf8")).not.toContain("secret.person");
});

test("an unreachable API leaves rows pending", async () => {
	addRow("a@example.com", "s1");
	const proc = Bun.spawn(["bun", join(import.meta.dir, "onboard-pending.ts"), "--data", dir, "--api-url", "http://127.0.0.1:1", "--key-file", api.keyFile, "--apply"], { stdout: "pipe", stderr: "pipe" });
	const out = await new Response(proc.stdout).text();
	await proc.exited;
	expect(out).toContain("left 1");
	expect(readOnboarded(dir).size).toBe(0);
});
