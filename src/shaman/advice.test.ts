import { describe, expect, test } from "bun:test";
import { COPY } from "../audit/copy";
import type { FindingId } from "../audit/copy";
import { fail, pass, unknown } from "../audit/finding";
import type { AuditReport, Finding, Group } from "../audit/types";
import { ADVICE, adviceFor, failedIn } from "./advice";
import { GROUPS, countFindings, firstResult } from "./first";

const report = (findings: Finding[]): AuditReport => ({ site: "harbor.example", takenAt: "2026-12-20T09:00:00.000Z", findings, notChecked: ["Page speed."] });
const failing = (Object.keys(COPY) as FindingId[]).filter((id) => "fail" in COPY[id]);
const idsOf = (g: Group): string[] => ADVICE.filter((a) => COPY[a.id].group === g).map((a) => a.id);

describe("advice", () => {
	test("every item that can fail has one entry, and no other item has one", () => {
		expect(ADVICE.map((a) => a.id).sort()).toEqual([...failing].sort());
		expect(adviceFor("ard-file")).toBeUndefined();
	});
	test("the order is the one in the specification", () => {
		expect(idsOf("found")).toEqual(["canonical", "open-graph", "sitemap", "robots-file", "ai-crawlers", "llms-txt"]);
		expect(idsOf("read")).toEqual(["fact-email", "fact-phone", "fact-hours", "fact-address", "fact-name", "alt-text", "headings", "fact-services", "structured-data", "business-type", "no-js-text"]);
		expect(idsOf("acted-on")).toEqual(["contact-route"]);
		expect(ADVICE.filter((a) => a.effort === "Hard").map((a) => a.id)).toEqual(["no-js-text"]);
	});
	test("the instructions are sentences without contractions", () => {
		for (const { todo } of ADVICE) {
			expect(todo).toMatch(/^[A-Z].*\.$/);
			expect(todo).not.toMatch(/n't|'re|'ll|'ve|\bit's\b/i);
		}
	});
	test("the easiest failed item comes first, whatever the order of the report", () => {
		const found = [fail("llms-txt", "x"), fail("sitemap", "x"), pass("canonical", "x"), fail("open-graph", "x"), fail("fact-email", "x")];
		expect(failedIn(found, "found").map((f) => f.id)).toEqual(["open-graph", "sitemap", "llms-txt"]);
	});
	test("a page without words is the first item in Read, because it causes the others", () => {
		const read = [fail("fact-phone", "x"), fail("headings", "x"), fail("no-js-text", "x")];
		expect(failedIn(read, "read").map((f) => f.id)).toEqual(["no-js-text", "fact-phone", "headings"]);
	});
	test("an item this list does not know goes last", () => {
		expect(failedIn([{ ...fail("sitemap", "x"), id: "new" }, fail("llms-txt", "x")], "found").map((f) => f.id)).toEqual(["llms-txt", "new"]);
	});
});

describe("the first result", () => {
	const all = failing.map((id) => fail(id, `evidence of ${id}`));
	const cut = firstResult(report([...all, fail("ard-file", "evidence of ard-file"), pass("mcp-card", "yes"), unknown("ard-pointer", "")]));
	test("holds one failed item for each group, everything that passed or could not be checked, and the counts of the rest", () => {
		expect(cut.report.findings.map((f) => f.id)).toEqual(["canonical", "mcp-card", "ard-pointer", "no-js-text", "contact-route"]);
		expect(cut.hidden).toEqual({ found: { failed: 5, optional: 1 }, read: { failed: 10, optional: 0 }, "acted-on": { failed: 0, optional: 0 } });
		expect(cut.counts).toEqual({ passed: 1, failed: 18, optional: 1, unchecked: 1 });
	});
	test("no hidden item is in the answer: not its id, its text or its evidence", () => {
		const text = JSON.stringify(cut);
		const hidden = [...all, fail("ard-file", "evidence of ard-file")].filter((f) => !cut.report.findings.some((s) => s.id === f.id));
		expect(hidden.length).toBe(16);
		for (const f of hidden) for (const part of [`"${f.id}"`, f.text, f.evidence]) expect(text).not.toContain(part);
	});
	test("nothing failed: what passed is shown, nothing is hidden", () => {
		const good = firstResult(report([pass("canonical", "x")]));
		expect(good.report.findings).toEqual([pass("canonical", "x")]);
		expect(Object.values(good.hidden)).toEqual(Array(3).fill({ failed: 0, optional: 0 }));
		expect(GROUPS).toEqual(["found", "read", "acted-on"]);
		expect(countFindings([])).toEqual({ passed: 0, failed: 0, optional: 0, unchecked: 0 });
	});
});
