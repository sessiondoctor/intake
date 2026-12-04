import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONSENT_VERSION, EARLY_ACCESS, PRODUCT_NAME, consentText } from "./copy";
import { toMarkdown } from "./logic/export";
import { PACKS } from "./packs";

const OLD = /hoodwink/i;

describe("product name", () => {
	test("the name, early access line, and consent version are the agreed ones", () => {
		expect(PRODUCT_NAME).toBe("Honest Receipt");
		expect(EARLY_ACCESS.startsWith("Honest Receipt early access.")).toBe(true);
		expect(CONSENT_VERSION).toBe("2026-12-04-v3");
		expect(consentText("a@b.co")).toContain("Honest Receipt may store");
	});

	test("every pack export carries the new name and never the old one", () => {
		for (const pack of Object.values(PACKS)) {
			const profile = pack.buildProfile({});
			const md = toMarkdown(profile, pack.compileRules({}));
			expect(md).toContain("Honest Receipt");
			expect(OLD.test(md)).toBe(false);
			expect(OLD.test(JSON.stringify(profile))).toBe(false);
		}
		expect(OLD.test(consentText(undefined))).toBe(false);
	});

	test("the built UI bundle has the new name and no old name in any case", async () => {
		const out = mkdtempSync(join(tmpdir(), "hr-bundle-"));
		try {
			// NODE_ENV=production: under bun test the dev build embeds absolute source paths, and the local folder name still carries the old name.
			const proc = Bun.spawn(["bun", "x", "vite", "build", "--outDir", out, "--emptyOutDir"], { stdout: "pipe", stderr: "pipe", env: { ...process.env, NODE_ENV: "production" } });
			expect(await proc.exited).toBe(0);
			const files = [join(out, "index.html"), ...readdirSync(join(out, "assets")).map((f) => join(out, "assets", f))];
			const all = files.map((f) => readFileSync(f, "utf8")).join("\n");
			expect(all).toContain("Honest Receipt");
			expect(OLD.test(all)).toBe(false);
		} finally {
			rmSync(out, { recursive: true, force: true });
		}
	}, 60000);
});
