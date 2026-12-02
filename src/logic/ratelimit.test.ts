import { describe, expect, test } from "bun:test";
import { createRateLimiter } from "./ratelimit";

describe("createRateLimiter", () => {
	test("allows up to the limit inside the window, then refuses", () => {
		const r = createRateLimiter(3, 1000);
		expect([0, 1, 2, 3].map((i) => r.allow("a", 100 + i))).toEqual([true, true, true, false]);
	});

	test("clients are counted separately and the window slides", () => {
		const r = createRateLimiter(1, 1000);
		expect(r.allow("a", 0)).toBe(true);
		expect(r.allow("b", 0)).toBe(true);
		expect(r.allow("a", 999)).toBe(false);
		expect(r.allow("a", 1000)).toBe(true);
	});

	test("refused requests do not extend the block", () => {
		const r = createRateLimiter(1, 1000);
		r.allow("a", 0);
		for (let t = 100; t < 900; t += 100) r.allow("a", t);
		expect(r.allow("a", 1000)).toBe(true);
	});

	test("a flood of distinct clients cannot grow the table without bound", () => {
		const r = createRateLimiter(1, 1000);
		for (let i = 0; i < 10000; i++) r.allow(`c${i}`, 0);
		expect(r.allow("new", 0)).toBe(false);
		expect(r.allow("new", 5000)).toBe(true);
	});
});
