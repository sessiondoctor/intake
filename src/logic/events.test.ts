import { describe, expect, test } from "bun:test";
import { createEvent, isEventType, isOwnSession, isValidEmail, shouldSend } from "./events";

describe("events", () => {
	test("createEvent stamps time and session", () => {
		expect(createEvent("started", "s1", 123)).toEqual({ type: "started", at: 123, session: "s1" });
		const e = createEvent("completed", "s2");
		expect(e.session).toBe("s2");
		expect(Math.abs(e.at - Date.now())).toBeLessThan(1000);
	});

	test("shouldSend is false for own sessions", () => {
		expect(shouldSend(true)).toBe(false);
		expect(shouldSend(false)).toBe(true);
	});

	test("isOwnSession reads the url flag or the stored flag", () => {
		expect(isOwnSession("?own=1", null)).toBe(true);
		expect(isOwnSession("", "1")).toBe(true);
		expect(isOwnSession("?own=0", "0")).toBe(false);
		expect(isOwnSession("", null)).toBe(false);
	});

	test("isEventType accepts known types only", () => {
		expect(isEventType("call_clicked")).toBe(true);
		expect(isEventType("pageview")).toBe(false);
		expect(isEventType(5)).toBe(false);
	});

	test("isValidEmail accepts simple addresses and rejects the rest", () => {
		expect(isValidEmail("a@b.co")).toBe(true);
		expect(isValidEmail(" a@b.co ")).toBe(true);
		for (const bad of ["", "a", "a@b", "@b.co", "a b@c.de", 5, null]) expect(isValidEmail(bad)).toBe(false);
		for (const bad of ['=HYPERLINK("http://x")@evil.com', "+1@evil.com", "-a@evil.com", "@a@evil.com", "a@-b.co", 'a"b@c.de', "a@b.c", "a@b..co", "a@" + "b".repeat(70) + ".co", "a".repeat(65) + "@b.co"]) expect([bad, isValidEmail(bad)]).toEqual([bad, false]);
		expect(isValidEmail("First.Last+tag@Sub.Example.co.uk")).toBe(true);
		expect(isValidEmail("a@" + "b".repeat(260) + ".co")).toBe(false);
	});
});
