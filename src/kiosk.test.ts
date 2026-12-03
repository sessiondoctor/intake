import { describe, expect, test } from "bun:test";
import { IDLE_LIMIT_MS, keysToClear, resetAll, resetApplies, shouldReset } from "./kiosk";

describe("shouldReset", () => {
	test("shouldReset is false before the limit and true after", () => {
		expect(IDLE_LIMIT_MS).toBe(120000);
		expect(shouldReset(1000, 1000)).toBe(false);
		expect(shouldReset(1000, 1000 + 119999)).toBe(false);
		expect(shouldReset(1000, 1000 + 120000)).toBe(true);
		expect(shouldReset(1000, 1000 + 500000)).toBe(true);
	});

	test("shouldReset takes a custom limit and ignores a clock that went backwards", () => {
		expect(shouldReset(0, 49, 50)).toBe(false);
		expect(shouldReset(0, 50, 50)).toBe(true);
		expect(shouldReset(5000, 1000)).toBe(false);
	});
});

describe("resetAll", () => {
	test("resetAll removes every listed key and leaves others", () => {
		const data = new Map([
			["a", "1"],
			["b", "2"],
			["keep", "3"],
		]);
		resetAll({ removeItem: (k) => void data.delete(k) }, ["a", "b", "missing"]);
		expect([...data.keys()]).toEqual(["keep"]);
	});

	test("resetAll survives a throwing storage and still tries the other keys", () => {
		const tried: string[] = [];
		const storage = {
			removeItem: (k: string) => {
				tried.push(k);
				throw new Error("blocked");
			},
		};
		expect(() => resetAll(storage, ["a", "b", "c"])).not.toThrow();
		expect(tried).toEqual(["a", "b", "c"]);
	});

	test("resetAll works on the real localStorage shape when one exists", () => {
		const store: Record<string, string> = { "intake-v1-site": "x", "intake-v1-site-scan": "y" };
		const fake: Pick<Storage, "removeItem"> = { removeItem: (k) => void delete store[k] };
		resetAll(fake, ["intake-v1-site", "intake-v1-site-scan"]);
		expect(store).toEqual({});
	});
});

describe("resetApplies", () => {
	test("resetApplies is false only on an empty landing screen", () => {
		expect(resetApplies("landing", false, false)).toBe(false);
		expect(resetApplies("landing", true, false)).toBe(true);
		expect(resetApplies("landing", false, true)).toBe(true);
		expect(resetApplies("landing", true, true)).toBe(true);
		for (const stage of ["scan", "findings", "interview", "results", "exit"]) expect([stage, resetApplies(stage, false, false)]).toEqual([stage, true]);
	});
});

describe("keysToClear", () => {
	test("keysToClear picks every intake key of every pack, the scan keys, and the own flag, and nothing else", () => {
		const keys = ["intake-v1", "intake-v1-contractor", "intake-v1-site", "intake-v1-site-scan", "own", "theme", "other-app", "owner", "intake-v2"];
		expect(keysToClear(keys)).toEqual(["intake-v1", "intake-v1-contractor", "intake-v1-site", "intake-v1-site-scan", "own"]);
		expect(keysToClear([])).toEqual([]);
	});
});
