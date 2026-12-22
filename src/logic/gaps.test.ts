import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { GAP_IDS } from "../packs/gapmap";
import { PACKS } from "../packs";
import { GAP_BANNER, fromViewStep, missingGaps, missingLine, orderForGaps, packHref, parseGaps, startStep, toViewStep } from "./gaps";
import { parseSaved, serializeSaved } from "./saved";
import { visibleQuestions } from "./visibility";

const ids = (qs: readonly { id: string }[]): string[] => qs.map((q) => q.id);

describe("parseGaps", () => {
	test("reads known ids in order, from a full address text", () => {
		expect(parseGaps("?pack=software&gaps=undo,approvals,records")).toEqual(["undo", "approvals", "records"]);
		expect(parseGaps("gaps=handoff")).toEqual(["handoff"]);
	});

	test("ignores unknown ids, empty parts, spaces and case variants", () => {
		expect(parseGaps("?gaps=approvals,nope,,%20records%20,APPROVALS,undo2")).toEqual(["approvals", "records"]);
	});

	test("dedupes, merges repeated params, and caps at the ten known ids", () => {
		expect(parseGaps("?gaps=undo,undo,undo&gaps=undo,records")).toEqual(["undo", "records"]);
		const flood = `?gaps=${[...GAP_IDS, ...GAP_IDS, ...GAP_IDS].join(",")}`;
		expect(parseGaps(flood)).toEqual([...GAP_IDS]);
		expect(parseGaps(flood).length).toBe(10);
	});

	test("tolerates junk and hostile input and never throws", () => {
		const hostile = ["", "?", "gaps", "?gaps=", "?gaps=%", "?gaps=%E0%A4%A", "?gaps=__proto__,constructor,toString,hasOwnProperty", "?gaps=<script>alert(1)</script>", "?gaps=../../etc/passwd", "?gaps=approvals%00,undo\u0000", "?gaps[]=undo", "?gaps=" + "a,".repeat(100000), "?gaps=" + "%".repeat(5000), "?x=1&&&=&gaps=undo&=", "??gaps=undo"];
		for (const h of hostile) expect(() => parseGaps(h)).not.toThrow();
		expect(parseGaps("?gaps=__proto__,constructor,toString,hasOwnProperty")).toEqual([]);
		expect(parseGaps("?gaps=<script>alert(1)</script>")).toEqual([]);
		expect(parseGaps("?gaps[]=undo")).toEqual([]);
		expect(parseGaps("?gaps=" + "a,".repeat(100000))).toEqual([]);
		for (const v of [undefined, null, 5, {}, [], ["gaps=undo"]]) expect(parseGaps(v)).toEqual([]);
	});

	test("a hostile value cannot reach a link or the page text", () => {
		const out = parseGaps("?gaps=undo&gaps=%22%3E%3Cimg%20src=x%3E,undo%22%3E%3Cimg%3E");
		expect(out).toEqual(["undo"]);
		expect(packHref("site", out)).toBe("?pack=site&gaps=undo");
	});
});

describe("orderForGaps", () => {
	test("puts the questions that cover the gaps first, in gap order; nothing is removed or changed", () => {
		for (const pack of Object.values(PACKS)) {
			const out = orderForGaps(pack.questions, pack.id, GAP_IDS);
			expect(out.length).toBe(pack.questions.length);
			expect(new Set(out)).toEqual(new Set(pack.questions));
			for (const q of out) expect(q).toBe(pack.questions.find((p) => p.id === q.id)!);
		}
		const sw = PACKS.software;
		expect(ids(orderForGaps(sw.questions, sw.id, ["spend_limits", "approvals"])).slice(0, 6)).toEqual(["spend_limit", "never_destructive", "never_secrets_ci", "never_customer_message", "never_post_public", "never_shared_state"]);
	});

	test("with no gaps, or none this pack covers, the order is the pack order", () => {
		const sw = PACKS.software;
		expect(orderForGaps(sw.questions, sw.id, [])).toEqual([...sw.questions]);
		expect(orderForGaps(sw.questions, sw.id, ["not_a_gap"])).toEqual([...sw.questions]);
		expect(orderForGaps(sw.questions, "no_such_pack", ["approvals"])).toEqual([...sw.questions]);
	});

	test("a question that covers two gaps appears once; the rest keep their relative order", () => {
		const sw = PACKS.software;
		const out = ids(orderForGaps(sw.questions, sw.id, ["escalation", "handoff"]));
		expect(out.slice(0, 5)).toEqual(["answers_to", "agent_blocked", "handoff", "handoff_contact", "agent_handoff"]);
		expect(out.filter((i) => i === "agent_blocked").length).toBe(1);
		expect(out.slice(5)).toEqual(ids(sw.questions).filter((i) => !out.slice(0, 5).includes(i)));
	});

	test("conditional questions stay behind the question they depend on, in every pack for every gap set", () => {
		for (const pack of Object.values(PACKS)) {
			const out = orderForGaps(pack.questions, pack.id, GAP_IDS);
			for (const q of out) if (q.showIf) expect(out.findIndex((x) => x.id === q.showIf!.question)).toBeLessThan(out.indexOf(q));
		}
	});

	test("no answer is filled in: the visible set and the answers are untouched", () => {
		const pack = PACKS.restaurant;
		const out = orderForGaps(pack.questions, pack.id, ["approvals"]);
		expect(ids(visibleQuestions(out, {}, [])).sort()).toEqual(ids(visibleQuestions(pack.questions, {}, [])).sort());
		const answers = { business_name: "Cafe", weekly_tasks: ["prices"], price_pct: "10" };
		expect(ids(visibleQuestions(out, answers, [])).sort()).toEqual(ids(visibleQuestions(pack.questions, answers, [])).sort());
	});
});

describe("missing gaps", () => {
	test("lists the gaps a pack has no question for, and the plain line says so", () => {
		expect(missingGaps("software", ["legal_text", "approvals", "customer_data"])).toEqual([]);
		expect(missingGaps("no_such_pack", ["approvals", "undo"])).toEqual(["approvals", "undo"]);
		expect(missingGaps("software", ["approvals"])).toEqual([]);
		expect(missingLine([])).toBeUndefined();
		expect(missingLine(["undo"])).toBe("This pack has no question yet for: a way to reverse a mistake.");
		expect(missingLine(["undo", "rule_changes"])).toContain("; who may change these rules.");
	});
});

describe("steps and storage", () => {
	const pack = PACKS.software;
	const shown = orderForGaps(pack.questions, pack.id, ["spend_limits"]);

	test("steps translate between the shown order and the pack order and back", () => {
		for (let s = 0; s < shown.length; s++) expect(toViewStep(shown, pack.questions, fromViewStep(shown, pack.questions, s))).toBe(s);
		expect(shown[0].id).toBe("spend_limit");
		expect(fromViewStep(shown, pack.questions, 0)).toBe(pack.questions.findIndex((q) => q.id === "spend_limit"));
		expect(fromViewStep(shown, pack.questions, 99)).toBe(0);
		expect(toViewStep(shown, pack.questions, 99)).toBe(0);
	});

	test("a fresh start begins at the first shown question; saved progress is kept", () => {
		expect(startStep(shown, pack.questions, true, 0)).toBe(pack.questions.findIndex((q) => q.id === "spend_limit"));
		expect(startStep(shown, pack.questions, false, 4)).toBe(4);
		expect(startStep(pack.questions, pack.questions, true, 0)).toBe(0);
	});

	test("saved progress keeps its shape and has no trace of the gaps", () => {
		const raw = serializeSaved({ answers: { business_name: "X" }, step: fromViewStep(shown, pack.questions, 0), skipped: [] });
		expect(Object.keys(JSON.parse(raw)).sort()).toEqual(["answers", "skipped", "step"]);
		expect(raw).not.toContain("gaps");
		expect(raw).not.toContain("spend_limits");
		expect(parseSaved(raw, pack.questions).step).toBe(pack.questions.findIndex((q) => q.id === "spend_limit"));
	});

	test("only the page reads the gaps: no saving, event, export, or handoff code mentions them", () => {
		const allowed = new Set(["App.tsx", "gaps.ts", "gapmap.ts", "GapBanner.tsx", "Picker.tsx", "picker.ts"]);
		const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
		const src = join(import.meta.dir, "..");
		for (const f of walk(src).filter((p) => /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p))) {
			const name = f.split(/[\\/]/).pop()!;
			if (!allowed.has(name)) expect([f, /gaps|gapmap/i.test(readFileSync(f, "utf8"))]).toEqual([f, false]);
		}
		for (const file of ["../../server.ts", "../../serve.ts"]) expect(/gaps/i.test(readFileSync(join(import.meta.dir, file), "utf8"))).toBe(false);
		const app = readFileSync(join(src, "App.tsx"), "utf8").split(/\r?\n/);
		for (const line of app.filter((l) => /gaps|linkGaps|missing/.test(l))) expect(/writeStore|persist|serializeSaved|fetch|createEvent|JSON\.stringify|track\(/.test(line)).toBe(false);
	});
});

describe("banner and links", () => {
	test("the banner copy is exactly the owner-approved text", () => {
		expect(GAP_BANNER).toBe("You came from the doctor. These questions cover the gaps it found.");
	});

	test("pack picker links keep the gaps and nothing else", () => {
		expect(packHref("site", [])).toBe("?pack=site");
		expect(packHref("site", ["undo", "records"])).toBe("?pack=site&gaps=undo,records");
	});
});
