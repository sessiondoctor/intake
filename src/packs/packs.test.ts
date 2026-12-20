import { describe, expect, test } from "bun:test";
import { EARLY_ACCESS } from "../copy";
import { toMarkdown } from "../logic/export";
import { createEvent } from "../logic/events";
import { TEMPLATES } from "../logic/rules";
import { DEFAULT_PACK_ID, PACKS, isPackId, selectPack, storeKey } from "./index";

const ALL = Object.values(PACKS);

describe("pack registry", () => {
	test("registry keys match pack ids", () => {
		for (const [key, p] of Object.entries(PACKS)) expect(p.id).toBe(key);
	});

	test("all packs are registered and the default exists", () => {
		expect(Object.keys(PACKS).sort()).toEqual(["agency", "appointments", "bookkeeping", "contractor", "property", "restaurant", "shop", "site", "software"]);
		expect(isPackId(DEFAULT_PACK_ID)).toBe(true);
	});

	test("isPackId rejects unknown, inherited, and non-string values", () => {
		for (const bad of ["", "plumber", "toString", "__proto__", 5, null, undefined]) expect(isPackId(bad)).toBe(false);
	});
});

describe("selectPack", () => {
	test("the query selects a known pack", () => {
		expect(selectPack("?pack=contractor").id).toBe("contractor");
		expect(selectPack("?pack=restaurant", "contractor").id).toBe("restaurant");
	});

	test("without a query the build default is used", () => {
		expect(selectPack("", "contractor").id).toBe("contractor");
	});

	test("without a query or build default the pack is restaurant", () => {
		expect(selectPack("").id).toBe("restaurant");
	});

	test("unknown query values fall back to the default", () => {
		expect(selectPack("?pack=plumber").id).toBe("restaurant");
		expect(selectPack("?pack=plumber", "contractor").id).toBe("contractor");
		expect(selectPack("?pack=toString").id).toBe("restaurant");
	});

	test("an unknown build default falls back to restaurant", () => {
		expect(selectPack("", "plumber").id).toBe("restaurant");
	});

	test("the query is read next to other flags", () => {
		expect(selectPack("?own=1&pack=contractor").id).toBe("contractor");
	});
});

describe("storeKey", () => {
	test("restaurant keeps its original key and other packs get their own", () => {
		expect(storeKey(PACKS.restaurant)).toBe("intake-v1");
		expect(storeKey(PACKS.contractor)).toBe("intake-v1-contractor");
		expect(storeKey(PACKS.site)).toBe("intake-v1-site");
	});
});

describe("every pack", () => {
	test("question count, besides the shared block, is 18 to 25, or 10 to 16 for the site pack", () => {
		for (const p of ALL) {
			const [min, max] = p.id === "site" ? [10, 16] : [18, 25];
			const own = p.questions.filter((q) => q.section !== "control");
			expect(own.length).toBeGreaterThanOrEqual(min);
			expect(own.length).toBeLessThanOrEqual(max);
		}
	});

	test("question ids are unique and the shared ids exist", () => {
		for (const p of ALL) {
			const ids = p.questions.map((q) => q.id);
			expect(new Set(ids).size).toBe(ids.length);
			for (const id of p.id === "site" ? ["business_name", "weekly_tasks", "never_text"] : ["business_name", "weekly_tasks", "never_review_reply", "never_text"]) expect(ids).toContain(id);
		}
	});

	test("choice, multi, and scenario questions have at least 2 options and scenarios carry approve or auto", () => {
		for (const p of ALL) {
			for (const q of p.questions) {
				if (q.kind === "choice" || q.kind === "multi" || q.kind === "scenario") expect((q.options ?? []).length).toBeGreaterThanOrEqual(2);
				if (q.kind === "scenario") expect(q.options!.map((o) => o.value).sort()).toEqual(["approve", "auto"]);
			}
		}
	});

	test("the five sections are covered", () => {
		for (const p of ALL) expect([...new Set(p.questions.map((q) => q.section))].sort()).toEqual(["basics", "control", "never", "scenarios", "weekly"]);
	});

	test("compiled rule ids are unique, start as proposed, and are deterministic", () => {
		for (const p of ALL) {
			const a = { weekly_tasks: ["reviews"], never_review_reply: "approve" };
			const rules = p.compileRules(a);
			expect(new Set(rules.map((r) => r.id)).size).toBe(rules.length);
			expect(rules.every((r) => r.status === "proposed")).toBe(true);
			expect(p.compileRules(a)).toEqual(p.compileRules({ ...a }));
		}
	});

	test("every parameterised rule has a template that renders its own text", () => {
		for (const p of ALL) {
			for (const r of p.compileRules({})) {
				if (Object.keys(r.params).length > 0) expect(TEMPLATES[r.id].render(r.params)).toBe(r.text);
			}
		}
	});

	test("export starts with the shared early access statement and has no banned words", () => {
		for (const p of ALL) {
			const a = { business_name: "Acme", never_text: "never be rude" };
			const md = toMarkdown(p.buildProfile(a), p.compileRules(a));
			expect(md.startsWith(EARLY_ACCESS)).toBe(true);
			for (const w of ["guarantee", "testimonial", "trusted by"]) expect(md.toLowerCase()).not.toContain(w);
		}
	});

	test("headline, title, and value line are not empty and are unique per pack", () => {
		for (const k of ["headline", "title", "valueLine"] as const) {
			const values = ALL.map((p) => p[k]);
			expect(values.every((v) => v.trim() !== "")).toBe(true);
			if (k !== "valueLine") expect(new Set(values).size).toBe(values.length);
		}
	});

	test("profile without answers still gives a summary", () => {
		for (const p of ALL) expect(p.buildProfile({}).summary.length).toBeGreaterThan(0);
	});
});

describe("events carry the pack id", () => {
	test("createEvent records the pack", () => {
		for (const p of ALL) expect(createEvent("started", "s1", 1, p.id)).toEqual({ type: "started", at: 1, session: "s1", pack: p.id });
	});
});
