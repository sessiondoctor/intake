import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
// Patterns are built from parts so this file never contains a stale name itself.
const HR = "h" + "r";
const HW = "hood" + "wink";
const SD = "session" + "doctor";
const OLD_NAMES = [/honest[ _-]?receipt/i, /hr\.tranzium/i, /hr[-_]intake/i, new RegExp(`${HR}-doctor`, "i"), new RegExp(`${HW}-(doctor|intake|site)`, "i"), new RegExp(`${HW}[.]ai`, "i"), new RegExp(`${SD}-site`, "i"), new RegExp(`tranzium/${HR}-`, "i")];
const SELF = "src/oldnames.test.ts";
const SKIP = /(^bun\.lock$|\.pem$)/;

const trackedFiles = async (): Promise<string[]> => {
	const proc = Bun.spawn(["git", "ls-files"], { cwd: ROOT, stdout: "pipe" });
	const out = await new Response(proc.stdout).text();
	expect(await proc.exited).toBe(0);
	return out.split("\n").map((f) => f.trim()).filter((f) => f && f !== SELF && !SKIP.test(f));
};

export const findOldNames = (text: string): string[] => {
	return OLD_NAMES.filter((re) => re.test(text)).map((re) => re.source);
};

describe("retired product names", () => {
	test("the finder sees each old name and ignores current names", () => {
		expect(findOldNames("Honest Receipt")).toHaveLength(1);
		expect(findOldNames("honest-receipt")).toHaveLength(1);
		expect(findOldNames("HonestReceipt")).toHaveLength(1);
		expect(findOldNames("https://hr.tranzium.com/")).toHaveLength(1);
		expect(findOldNames("/opt/hr-intake")).toHaveLength(1);
		expect(findOldNames(`${HR}-doctor`)).toHaveLength(1);
		expect(findOldNames(`D:/projects/${HW}-intake`)).toHaveLength(1);
		expect(findOldNames(`${HW}-site`)).toHaveLength(1);
		expect(findOldNames(`${SD}-site`)).toHaveLength(1);
		expect(findOldNames(`git@github.com:tranzium/${HR}-intake.git`).length).toBeGreaterThan(0);
		expect(findOldNames("git@github.com:sessiondoctor/intake.git D:/projects/sessiondoctor-website sessiondoctor-api")).toEqual([]);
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
