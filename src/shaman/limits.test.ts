import { describe, expect, test } from "bun:test";
import { DAY_MS, DEFAULT_CACHE_MS, HOUR_MS, RULES, cacheMsFrom, checkLimits } from "./limits";

const T0 = Date.UTC(2026, 11, 20, 9, 0, 0);

describe("checkLimits", () => {
	test("no earlier runs: allowed", () => {
		expect(checkLimits([], T0)).toEqual({ allowed: true });
	});
	test("one run blocks for 3 hours, then allows at that exact moment", () => {
		expect(checkLimits([T0], T0 + 1)).toEqual({ allowed: false, nextAllowedAt: T0 + 3 * HOUR_MS, limit: "3h" });
		expect(checkLimits([T0], T0 + 3 * HOUR_MS - 1)).toEqual({ allowed: false, nextAllowedAt: T0 + 3 * HOUR_MS, limit: "3h" });
		expect(checkLimits([T0], T0 + 3 * HOUR_MS)).toEqual({ allowed: true });
	});
	test("seven runs in a week block until the oldest of the last seven leaves the window", () => {
		const runs = Array.from({ length: 7 }, (_, i) => T0 + i * 4 * HOUR_MS);
		const now = runs[6] + 3 * HOUR_MS;
		expect(checkLimits(runs, now)).toEqual({ allowed: false, nextAllowedAt: runs[0] + 7 * DAY_MS, limit: "7d" });
		expect(checkLimits(runs, runs[0] + 7 * DAY_MS)).toEqual({ allowed: true });
	});
	test("six runs in a week and none in 3 hours: allowed", () => {
		const runs = Array.from({ length: 6 }, (_, i) => T0 + i * 4 * HOUR_MS);
		expect(checkLimits(runs, runs[5] + 3 * HOUR_MS)).toEqual({ allowed: true });
	});
	test("when both rules are full, the later moment wins", () => {
		const runs = Array.from({ length: 7 }, (_, i) => T0 + i * 24 * HOUR_MS);
		const now = runs[6] + HOUR_MS;
		expect(checkLimits(runs, now)).toEqual({ allowed: false, nextAllowedAt: runs[0] + 7 * DAY_MS, limit: "7d" });
	});
	test("runs older than the longest window are ignored, and the input is not changed", () => {
		const runs = [T0 - 30 * DAY_MS, T0 - 8 * DAY_MS];
		const copy = [...runs];
		expect(checkLimits(runs, T0)).toEqual({ allowed: true });
		expect(runs).toEqual(copy);
	});
	test("rules are the owner's numbers", () => {
		expect(RULES).toEqual([{ max: 1, windowMs: 3 * HOUR_MS, name: "3h" }, { max: 7, windowMs: 7 * DAY_MS, name: "7d" }]);
	});
});

describe("cacheMsFrom", () => {
	test("default is 15 minutes", () => {
		expect(DEFAULT_CACHE_MS).toBe(900000);
		for (const v of [undefined, "", "  ", "abc", "-5", "NaN"]) expect([v, cacheMsFrom(v)]).toEqual([v, 900000]);
	});
	test("seconds are read, zero turns the cache off, and it stays under the shortest limit window", () => {
		expect(cacheMsFrom("60")).toBe(60000);
		expect(cacheMsFrom("0")).toBe(0);
		expect(cacheMsFrom("999999")).toBe(3 * HOUR_MS - 1);
	});
});
