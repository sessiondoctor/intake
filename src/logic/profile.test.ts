import { describe, expect, test } from "bun:test";
import { restaurant } from "../packs/restaurant";
import { MAX_TEXT, truncate } from "./profile";

const { buildProfile } = restaurant;

describe("buildProfile", () => {
	test("buildProfile truncates free text at 500 characters", () => {
		const long = "x".repeat(700);
		const p = buildProfile({ business_name: long, never_text: long, customers: long });
		expect(p.name.length).toBe(MAX_TEXT);
		expect(p.neverList.every((n) => n.length <= MAX_TEXT + 100)).toBe(true);
		expect(p.neverList.find((n) => n.startsWith("x"))?.length).toBe(MAX_TEXT);
		expect(p.summary).not.toContain("x".repeat(MAX_TEXT + 1));
	});

	test("truncate leaves short text alone", () => {
		expect(truncate("abc")).toBe("abc");
	});

	test("falls back to a neutral name when the name is blank", () => {
		expect(buildProfile({ business_name: "   " }).name).toBe("Your business");
	});

	test("weekly tasks use the owner-facing labels", () => {
		const p = buildProfile({ weekly_tasks: ["menu", "reviews"] });
		expect(p.weekly).toEqual(["Update the menu", "Reply to customer reviews"]);
	});

	test("never list reflects the allergen and promise answers", () => {
		const p = buildProfile({ never_allergen: "no", never_promise: "no", never_review_reply: "never" });
		expect(p.neverList.length).toBe(3);
		expect(buildProfile({ never_allergen: "yes", never_promise: "yes" }).neverList).toEqual([]);
	});

	test("summary mentions name and kind", () => {
		const p = buildProfile({ business_name: "Joe's", kind: "bakery" });
		expect(p.summary).toContain("Joe's");
		expect(p.summary).toContain("bakery");
		expect(p.kind).toBe("bakery");
	});

	test("empty answers still give a profile", () => {
		const p = buildProfile({});
		expect(p.weekly).toEqual([]);
		expect(p.summary.length).toBeGreaterThan(0);
	});
});
