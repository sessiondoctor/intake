import { describe, expect, test } from "bun:test";
import { IDLE_LIMIT_MS, keysToClear, kioskMode, resetAll, resetApplies, shouldReset } from "./kiosk";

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

describe("kioskMode", () => {
	test("kioskMode is on only for ?kiosk=1", () => {
		expect(kioskMode("?kiosk=1")).toBe(true);
		expect(kioskMode("?pack=site&kiosk=1")).toBe(true);
		for (const search of ["", "?pack=site", "?kiosk=0", "?kiosk=", "?kiosk=true", "?kiosk"]) expect([search, kioskMode(search)]).toEqual([search, false]);
	});
});

describe("resetApplies", () => {
	test("resetApplies is false outside kiosk mode, whatever the stage or saved state", () => {
		for (const stage of ["landing", "scan", "findings", "interview", "results", "exit"]) for (const saved of [false, true]) expect([stage, saved, resetApplies(false, stage, saved, saved)]).toEqual([stage, saved, false]);
	});

	test("resetApplies in kiosk mode is false only on an empty landing screen", () => {
		expect(resetApplies(true, "landing", false, false)).toBe(false);
		expect(resetApplies(true, "landing", true, false)).toBe(true);
		expect(resetApplies(true, "landing", false, true)).toBe(true);
		expect(resetApplies(true, "landing", true, true)).toBe(true);
		for (const stage of ["scan", "findings", "interview", "results", "exit"]) expect([stage, resetApplies(true, stage, false, false)]).toEqual([stage, true]);
	});

	test("resetApplies follows the url: no idle reset for a plain visit, an idle reset with ?kiosk=1", () => {
		expect(resetApplies(kioskMode("?pack=site"), "interview", true, true)).toBe(false);
		expect(resetApplies(kioskMode("?pack=site&kiosk=1"), "interview", true, true)).toBe(true);
	});
});

describe("saved state survives without kiosk mode", () => {
	test("a plain visit never clears: the reset needs kiosk mode, so the stored answers and scan stay", () => {
		const store: Record<string, string> = { "intake-v1-site": "answers", "intake-v1-site-scan": "scan" };
		const idleFor = IDLE_LIMIT_MS * 10;
		const reset = resetApplies(kioskMode(""), "interview", true, true) && shouldReset(0, idleFor);
		if (reset) resetAll({ removeItem: (k) => void delete store[k] }, keysToClear(Object.keys(store)));
		expect(store).toEqual({ "intake-v1-site": "answers", "intake-v1-site-scan": "scan" });
	});

	test("with ?kiosk=1 the same idle time clears every stored key", () => {
		const store: Record<string, string> = { "intake-v1-site": "answers", "intake-v1-site-scan": "scan" };
		const reset = resetApplies(kioskMode("?kiosk=1"), "interview", true, true) && shouldReset(0, IDLE_LIMIT_MS * 10);
		if (reset) resetAll({ removeItem: (k) => void delete store[k] }, keysToClear(Object.keys(store)));
		expect(store).toEqual({});
	});
});

describe("keysToClear", () => {
	test("keysToClear picks every intake key of every pack, the scan keys, and the own flag, and nothing else", () => {
		const keys = ["intake-v1", "intake-v1-contractor", "intake-v1-site", "intake-v1-site-scan", "own", "theme", "other-app", "owner", "intake-v2"];
		expect(keysToClear(keys)).toEqual(["intake-v1", "intake-v1-contractor", "intake-v1-site", "intake-v1-site-scan", "own"]);
		expect(keysToClear([])).toEqual([]);
	});
});
