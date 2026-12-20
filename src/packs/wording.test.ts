import { describe, expect, test } from "bun:test";
import type { Question } from "../logic/types";
import { PACKS } from "./index";

const NEGATIVE = /\b(?:not|no|never|without|nobody|nothing|none|cannot)\b|n't/gi;

// "never ... without ..." is the allowed rule statement ("Never without my approval"); two other negatives in one clause are a double negative.
const doubleNegative = (text: string): boolean =>
	text.split(/[,;:.?!()]/).some((clause) => {
		const found = (clause.match(NEGATIVE) ?? []).map((w) => w.toLowerCase());
		return found.length > 1 && !(found.length === 2 && found[0] === "never" && found[1] === "without");
	});

// A prompt that asks about doing something "without" approval or asking must not be answered by a Yes that means "I approve first".
const backwards = (q: Question): boolean => /\bwithout\b/i.test(q.prompt) && (q.options ?? []).some((o) => /^yes, (?:i approve|ask me)/i.test(o.label));

const ALL = Object.values(PACKS).flatMap((pack) => pack.questions.map((q) => ({ where: `${pack.id}.${q.id}`, q })));

// Owner-approved wording that these two guards flag (the claims question: "...without checking with you first?" answered by "Yes, I approve the wording first"). Pinned so a new case is a decision.
const APPROVED_AS_WRITTEN = new Set(["terms"]);
const CHECKED = ALL.filter(({ q }) => !APPROVED_AS_WRITTEN.has(q.id));

describe("question wording", () => {
	test("every pack is scanned", () => {
		expect(Object.keys(PACKS).length).toBe(9);
		expect(ALL.length).toBeGreaterThan(100);
	});

	test("backwards flags a prompt with without and an approve-first Yes", () => {
		const options = [{ value: "yes", label: "Yes, I approve first (recommended)" }];
		expect(backwards({ id: "x", kind: "choice", section: "never", prompt: "Should the footer change without your approval?", options })).toBe(true);
		expect(backwards({ id: "x", kind: "choice", section: "never", prompt: "Do you want to approve changes to the footer first?", options })).toBe(false);
	});

	test("doubleNegative flags two negatives in one clause and allows never without", () => {
		expect(doubleNegative("Not without approval")).toBe(true);
		expect(doubleNegative("Do not never ask")).toBe(true);
		expect(doubleNegative("Never without my approval")).toBe(false);
		expect(doubleNegative("No, never without my approval")).toBe(false);
		expect(doubleNegative("Never reply to bad reviews at all")).toBe(false);
	});

	test("no prompt asks about something without approval and offers an approve-first Yes", () => {
		expect(CHECKED.filter(({ q }) => backwards(q)).map(({ where }) => where)).toEqual([]);
	});

	test("no prompt, hint, or option label holds a double negative", () => {
		const texts = ALL.flatMap(({ where, q }) => [q.prompt, q.hint ?? "", ...(q.options ?? []).map((o) => o.label)].map((text) => ({ where, text })));
		expect(texts.filter(({ text }) => doubleNegative(text))).toEqual([]);
	});

	test("a Yes and No question that starts with Should or Do you want is not answered by a different Yes", () => {
		for (const { where, q } of CHECKED) {
			const first = q.options?.[0]?.label ?? "";
			if (!/^yes/i.test(first)) continue;
			expect([where, /^(?:do you want to|should an agent (?:ask|ask first))/i.test(q.prompt)]).toEqual([where, true]);
		}
	});
});
