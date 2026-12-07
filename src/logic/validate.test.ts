import { describe, expect, test } from "bun:test";
import { cleanProfile, cleanRules, clampAt, isSession, neutralize, rememberBounded, submissionId } from "./validate";

const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);

describe("isSession", () => {
	test("isSession accepts ids and refuses line separators, spaces, controls, and long text", () => {
		for (const ok of ["s1", "s-lq3k2-ab12cd34", "3f2b8c1e-aaaa-bbbb-cccc-1234567890ab", "a.b:c_d-e"]) expect(isSession(ok)).toBe(true);
		for (const bad of ["", "a b", "a" + LS + "b", "a" + PS + "b", "a\nb", "a\u0000b", "x".repeat(101), 5, null, undefined, "é"]) expect([bad, isSession(bad)]).toEqual([bad, false]);
	});
});

describe("clampAt", () => {
	test("clampAt keeps small honest values and clamps the rest", () => {
		expect(clampAt(5, 1000)).toBe(5);
		expect(clampAt(1000.9, 2000)).toBe(1000);
		expect(clampAt(-5, 1000)).toBe(0);
		expect(clampAt(1e308, 1000)).toBe(1000 + 24 * 60 * 60 * 1000);
		for (const bad of [Number.NaN, Infinity, -Infinity, "5", null, undefined, {}]) expect(clampAt(bad, 777)).toBe(777);
	});
});

describe("neutralize", () => {
	test("neutralize removes leading formula characters, control characters, and line separators", () => {
		expect(neutralize('=HYPERLINK("http://x")')).toBe('HYPERLINK("http://x")');
		expect(neutralize("+1 555")).toBe("1 555");
		expect(neutralize("-cmd")).toBe("cmd");
		expect(neutralize("@SUM(1)")).toBe("SUM(1)");
		expect(neutralize(" \t=x")).toBe("x");
		expect(neutralize("a" + LS + "b" + PS + "c\u0000d\ne")).toBe("a b c d e");
		expect(neutralize("Joe's Diner")).toBe("Joe's Diner");
		expect(neutralize("a-b+c=d@e")).toBe("a-b+c=d@e");
	});
});

describe("cleanProfile and cleanRules", () => {
	test("cleanProfile keeps known fields, drops unknown ones, and cleans text", () => {
		expect(cleanProfile({ name: "=Joe" + LS + "", kind: "cafe", summary: "s", weekly: ["a", "b"], neverList: ["n"], extra: "gone" })).toEqual({ name: "Joe", kind: "cafe", summary: "s", weekly: ["a", "b"], neverList: ["n"] });
		expect(cleanProfile({ name: "Joe" })).toEqual({ name: "Joe" });
		expect(cleanProfile({})).toEqual({});
	});

	test("cleanProfile refuses wrong shapes and sizes", () => {
		for (const bad of [null, "x", 5, [], { name: 5 }, { weekly: "a" }, { weekly: [1] }, { weekly: Array(51).fill("a") }]) expect([JSON.stringify(bad), cleanProfile(bad)]).toEqual([JSON.stringify(bad), null]);
		expect(cleanProfile({ name: "x".repeat(5000) })!.name!.length).toBe(200);
	});

	test("cleanRules keeps known fields and cleans text", () => {
		expect(cleanRules([{ id: "x" }])).toEqual([{ id: "x" }]);
		expect(cleanRules([{ id: "price_change", text: "+Price", status: "confirmed", params: { pct: 10 }, note: "ok", extra: 1 }])).toEqual([{ id: "price_change", text: "Price", status: "confirmed", params: { pct: 10 }, note: "ok" }]);
		expect(cleanRules([])).toEqual([]);
	});

	test("cleanRules refuses wrong shapes and sizes", () => {
		const bad: unknown[] = [null, {}, "x", [1], [{}], [{ id: 5 }], [{ id: "a b" }], [{ id: "a", status: "weird" }], [{ id: "a", params: { pct: "5" } }], [{ id: "a", params: { pct: Infinity } }], [{ id: "a", params: [] }], [{ id: "a", text: 5 }], Array(101).fill({ id: "a" }), [{ id: "a", params: Object.fromEntries(Array.from({ length: 11 }, (_, i) => ["k" + i, 1])) }]];
		for (const b of bad) expect([JSON.stringify(b)?.slice(0, 40), cleanRules(b)]).toEqual([JSON.stringify(b)?.slice(0, 40), null]);
	});
});

describe("rememberBounded", () => {
	test("rememberBounded reports repeats and forgets the oldest keys past the limit", () => {
		const set = new Set<string>();
		expect(rememberBounded(set, "a", 2)).toBe(false);
		expect(rememberBounded(set, "a", 2)).toBe(true);
		rememberBounded(set, "b", 2);
		rememberBounded(set, "c", 2);
		expect([...set]).toEqual(["b", "c"]);
		expect(rememberBounded(set, "a", 2)).toBe(false);
		for (let i = 0; i < 5000; i++) rememberBounded(set, "k" + i, 100);
		expect(set.size).toBe(100);
	});
});

describe("submissionId", () => {
	test("is stable, differs per input and matches the API pattern", () => {
		const id = submissionId("s1", "a@b.co");
		expect(submissionId("s1", "a@b.co")).toBe(id);
		expect(submissionId("s2", "a@b.co")).not.toBe(id);
		expect(submissionId("s1", "c@b.co")).not.toBe(id);
		expect(id).toMatch(/^sub_[0-9a-f]{40}$/);
		expect(id).toMatch(/^[A-Za-z0-9._:-]{1,100}$/);
	});
	test("does not contain the session or the email", () => {
		const id = submissionId("session-visible", "owner@example.com");
		expect(id).not.toContain("session-visible");
		expect(id).not.toContain("owner");
	});
});
