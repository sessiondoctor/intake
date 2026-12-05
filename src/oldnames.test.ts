import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const OLD_NAMES = [/honest[ _-]?receipt/i, /hr\.tranzium/i, /hr[-_]intake/i];
// The remote repository name is stale on purpose; the remote URL is the only survivor.
const REMOTE_URL = "git@github.com:tranzium/hr-intake.git";
const SELF = "src/oldnames.test.ts";
const SKIP = /(^bun\.lock$|\.pem$)/;

const trackedFiles = async (): Promise<string[]> => {
	const proc = Bun.spawn(["git", "ls-files"], { cwd: ROOT, stdout: "pipe" });
	const out = await new Response(proc.stdout).text();
	expect(await proc.exited).toBe(0);
	return out.split("\n").map((f) => f.trim()).filter((f) => f && f !== SELF && !SKIP.test(f));
};

export const findOldNames = (text: string): string[] => {
	const clean = text.split(REMOTE_URL).join("");
	return OLD_NAMES.filter((re) => re.test(clean)).map((re) => re.source);
};

describe("retired product names", () => {
	test("the finder sees each old name and ignores the remote URL", () => {
		expect(findOldNames("Honest Receipt")).toHaveLength(1);
		expect(findOldNames("honest-receipt")).toHaveLength(1);
		expect(findOldNames("HonestReceipt")).toHaveLength(1);
		expect(findOldNames("https://hr.tranzium.com/")).toHaveLength(1);
		expect(findOldNames("/opt/hr-intake")).toHaveLength(1);
		expect(findOldNames(`remote ${REMOTE_URL}`)).toEqual([]);
		expect(findOldNames("SessionDoctor")).toEqual([]);
	});

	test("no tracked source, deploy, or doc file carries an old name", async () => {
		const hits: string[] = [];
		for (const file of await trackedFiles()) {
			const found = findOldNames(readFileSync(join(ROOT, file), "utf8"));
			if (found.length) hits.push(`${file}: ${found.join(", ")}`);
		}
		expect(hits).toEqual([]);
	});
});
