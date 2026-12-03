import { describe, expect, test } from "bun:test";
import { clientKey, createRateLimiter } from "./ratelimit";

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

	test("a full table still serves a new client and evicts the least recently used one", () => {
		const r = createRateLimiter(1, 1000, 3);
		for (const c of ["a", "b", "c"]) expect(r.allow(c, 0)).toBe(true);
		expect(r.allow("a", 1)).toBe(false);
		expect(r.allow("d", 2)).toBe(true);
		expect(r.allow("a", 3)).toBe(false);
		expect(r.allow("b", 4)).toBe(true);
	});

	test("a flood of distinct clients never locks out a new client and the table stays bounded", () => {
		const r = createRateLimiter(1, 1000, 100);
		for (let i = 0; i < 10000; i++) expect(r.allow("c" + i, 0)).toBe(true);
		expect(r.allow("new", 0)).toBe(true);
		expect(r.allow("new", 1)).toBe(false);
	});
});

describe("clientKey", () => {
	test("many distinct IPv6 addresses within one /64 count as one client", () => {
		const r = createRateLimiter(2, 1000);
		const keys = new Set<string>();
		for (let i = 0; i < 50; i++) keys.add(clientKey("2001:db8:1:2:" + i.toString(16) + ":" + (i * 7).toString(16) + "::" + i.toString(16)));
		expect(keys.size).toBe(1);
		const key = [...keys][0];
		expect([r.allow(key, 0), r.allow(key, 1), r.allow(key, 2)]).toEqual([true, true, false]);
		expect(clientKey("2001:db8:1:3::1")).not.toBe(key);
		expect(clientKey("2001:0db8:0001:0002:ffff:ffff:ffff:ffff")).toBe(key);
	});

	test("IPv4 stays as is, IPv4-mapped IPv6 is the IPv4 address, and junk is kept as text", () => {
		expect(clientKey("203.0.113.9")).toBe("203.0.113.9");
		expect(clientKey("::ffff:203.0.113.9")).toBe("203.0.113.9");
		expect(clientKey("unknown")).toBe("unknown");
		expect(clientKey("::1")).toBe("0:0:0:0::/64");
	});
});
