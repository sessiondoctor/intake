import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { Findings } from "./Findings";
import { Landing } from "./Landing";
import { PACKS } from "../packs";
import { Scan, normalizeUrl } from "./Scan";
import { buildFindings } from "../scan/findings";
import { parsePage } from "../scan/parse";

const page = parsePage(readFileSync(join(import.meta.dir, "..", "scan", "fixtures", "static.html"), "utf8"), "https://bakery.example/");

describe("scan components render", () => {
	test("Scan shows the address field, the scan button, and the way out", () => {
		const html = renderToString(<Scan onResult={() => undefined} onSkip={() => undefined} onBack={() => undefined} />);
		expect(html).toContain("Web address");
		expect(html).toContain("Scan my site");
		expect(html).toContain("Continue without a scan");
		expect(html).toContain("We never ask for a password");
	});

	test("Findings lists every finding with its source page and the three actions, and escapes page text", () => {
		const hostile = parsePage("<title>&lt;img src=x onerror=alert(1)&gt;</title>", "https://h.example/");
		const html = renderToString(<Findings findings={[...buildFindings([page], { https: true }), ...buildFindings([hostile], { https: true })]} onChange={() => undefined} onBack={() => undefined} onNext={() => undefined} />);
		expect(html).toContain("Maple Street Bakery - fresh bread daily");
		expect(html).toContain("Found on: <!-- -->https://bakery.example/");
		expect(html).toContain("Correct");
		expect(html).toContain("Fix");
		expect(html).toContain("Ignore");
		expect(html).not.toContain("<img src=x");
		expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
	});

	test("normalizeUrl adds https for a bare name and leaves schemes alone", () => {
		expect(normalizeUrl(" example.com ")).toBe("https://example.com");
		expect(normalizeUrl("http://example.com")).toBe("http://example.com");
		expect(normalizeUrl("")).toBe("");
	});
});

describe("shared tablet wording", () => {
	test("the address field and the email field turn autocomplete off, and Exit says where the download goes and that sending needs a contact", async () => {
		const { Exit } = await import("./Exit");
		const { site } = await import("../packs/site");
		const scan = renderToString(<Scan onResult={() => undefined} onSkip={() => undefined} onBack={() => undefined} />);
		expect(scan).toContain('autoComplete="off"');
		const exit = renderToString(<Exit pack={site} profile={site.buildProfile({})} rules={[]} session="s1" track={() => undefined} onBack={() => undefined} onNextCustomer={() => undefined} />);
		expect(exit).toContain('autoComplete="off"');
		expect(exit).not.toContain('autoComplete="email"');
		expect(exit).toContain("Downloads folder");
		expect(exit).toContain("PLACEHOLDER");
		expect(exit).toContain("Next customer");
	});
});

describe("talk to a person", () => {
	test("a booking link wins, an email line is the fallback, and with neither nothing shows (never a set-up note)", async () => {
		const { TalkToPerson } = await import("./Exit");
		const link = renderToString(<TalkToPerson callUrl="https://cal.example/x" contactEmail="hello@example.com" />);
		expect(link).toContain("Book a call");
		expect(link).toContain('href="https://cal.example/x"');
		const mail = renderToString(<TalkToPerson contactEmail="hello@example.com" />);
		expect(mail).toContain("mailto:hello@example.com");
		expect(mail).not.toContain("Book a call");
		expect(renderToString(<TalkToPerson />)).toBe("");
		for (const html of [link, mail]) expect(html).not.toContain("PLACEHOLDER");
	});
});

describe("inline messages for bad numbers", () => {
	test("Interview shows a message with the value that will be used when a percent answer is not valid, and none otherwise", async () => {
		const { Interview } = await import("./Interview");
		const { restaurant } = await import("../packs/restaurant");
		const step = restaurant.questions.findIndex((q) => q.kind === "number");
		const show = (value: string | undefined) => renderToString(<Interview questions={restaurant.questions} answers={value === undefined ? {} : { [restaurant.questions[step].id]: value }} step={step} onChange={() => undefined} onDone={() => undefined} onExit={() => undefined} />);
		for (const bad of ["abc", "0", "101", "-4"]) {
			const html = show(bad);
			expect(html).toContain("That is not a number from 1 to 100. If you continue we will use 10.");
			expect(html).toContain('role="alert"');
		}
		for (const fine of [undefined, "", "15"]) expect(show(fine)).not.toContain("That is not a number");
	});
});

describe("long words wrap (stylesheet)", () => {
	test("the stylesheet lets long text break inside the page for the profile, rules, findings, and answers", () => {
		const css = readFileSync(join(import.meta.dir, "..", "index.css"), "utf8");
		const rule = css.split("}").find((block) => /overflow-wrap:\s*anywhere/.test(block) && /word-break:\s*break-word/.test(block));
		expect(rule).toBeDefined();
		const selectors = rule!.split("{")[0].split(",").map((s) => s.trim());
		for (const needed of [".profile", ".rule-text", ".rule", ".card", ".small", "p", "li", "h1", "h2", "h3", "label"]) expect([needed, selectors.includes(needed)]).toEqual([needed, true]);
	});
});

describe("landing", () => {
	test("it lists every kind of business, links the others and marks the current one", () => {
		const html = renderToString(<Landing pack={PACKS.shop} onStart={() => undefined} hasSaved={false} />);
		for (const p of Object.values(PACKS)) expect(html).toContain(p.title.replace(/'/g, "&#x27;"));
		expect(html).toContain('href="?pack=software"');
		expect(html).not.toContain('href="?pack=shop"');
	});

	test("Start over shows only when something is saved, as an in-page control", () => {
		const fresh = renderToString(<Landing pack={PACKS.shop} onStart={() => undefined} hasSaved={false} onStartOver={() => undefined} />);
		expect(fresh).not.toContain("Start over");
		expect(fresh).toContain("Start</button>");
		const saved = renderToString(<Landing pack={PACKS.shop} onStart={() => undefined} hasSaved={true} onStartOver={() => undefined} />);
		expect(saved).toContain("Start over");
		expect(saved).toContain("Continue");
		expect(saved).not.toContain("Yes, clear them");
	});
});

describe("skip and conditional questions in the interview", () => {
	const show = async (answers: Record<string, string | string[]>, skipped: string[], id: string) => {
		const { Interview } = await import("./Interview");
		const { restaurant } = await import("../packs/restaurant");
		const step = restaurant.questions.findIndex((q) => q.id === id);
		return renderToString(<Interview questions={restaurant.questions} answers={answers} skipped={skipped} step={step} onChange={() => undefined} onDone={() => undefined} onExit={() => undefined} />);
	};

	test("every question except business_name has the skip button, as a real button", async () => {
		const { restaurant } = await import("../packs/restaurant");
		for (const q of restaurant.questions) {
			const html = await show({ weekly_tasks: ["prices"] }, [], q.id);
			if (q.id === "business_name") expect(html).not.toContain("Skip, this does not apply");
			else expect([q.id, html.includes('<button type="button" class="skip">Skip, this does not apply</button>')]).toEqual([q.id, true]);
		}
	});

	test("a skipped question shows the note and the undo, and no field or skip button", async () => {
		const html = await show({}, ["discount_pct"], "discount_pct");
		expect(html).toContain("Skipped. Nothing is applied for this question.");
		expect(html).toContain("Answer it instead");
		expect(html).toContain('role="status"');
		expect(html).not.toContain("Skip, this does not apply");
		expect(html).not.toContain('inputMode="decimal"');
	});

	test("business_name stays required, even if stored as skipped", async () => {
		const html = await show({}, ["business_name"], "business_name");
		expect(html).toContain("disabled");
		expect(html).not.toContain("Answer it instead");
	});

	test("the counter counts visible questions only", async () => {
		const { restaurant } = await import("../packs/restaurant");
		const total = restaurant.questions.length;
		const without = await show({ weekly_tasks: ["menu"] }, [], "weekly_tasks");
		const withPrices = await show({ weekly_tasks: ["prices"] }, [], "weekly_tasks");
		expect(without).toContain(`of <!-- -->${total - 1}`);
		expect(withPrices).toContain(`of <!-- -->${total}`);
	});

	test("the percent question is hidden: the step before it leads past it", async () => {
		const { restaurant } = await import("../packs/restaurant");
		const { nextStep } = await import("../logic/visibility");
		const weekly = restaurant.questions.findIndex((q) => q.id === "weekly_tasks");
		const target = (tasks: string[]) => restaurant.questions[nextStep(restaurant.questions, { weekly_tasks: tasks }, [], weekly)!].id;
		expect(target(["menu"])).toBe("discount_pct");
		expect(target(["prices"])).toBe("price_pct");
	});
});

describe("skipped questions on the review screen", () => {
	test("Results lists skips plainly and lists nothing when none were skipped", async () => {
		const { Results } = await import("./Results");
		const { restaurant } = await import("../packs/restaurant");
		const { skippedFor } = await import("../packs/compile");
		const render = (skipped: string[]) => renderToString(<Results profile={restaurant.buildProfile({})} rules={[]} skipped={skippedFor(restaurant, {}, skipped)} onRules={() => undefined} track={() => undefined} onBack={() => undefined} onNext={() => undefined} />);
		const html = render(["discount_pct", "team_size"]);
		expect(html).toContain("Skipped questions");
		expect(html).toContain("Skipped: this rule is not applied");
		expect(html).toContain("Skipped: this answer is not used");
		expect(html).toContain(restaurant.questions.find((q) => q.id === "discount_pct")!.prompt);
		expect(render([])).not.toContain("Skipped questions");
	});

	test("a question hidden by a condition is not listed as skipped", async () => {
		const { Results } = await import("./Results");
		const { restaurant } = await import("../packs/restaurant");
		const { skippedFor } = await import("../packs/compile");
		const items = skippedFor(restaurant, { weekly_tasks: ["menu"] }, ["price_pct"]);
		const html = renderToString(<Results profile={restaurant.buildProfile({})} rules={[]} skipped={items} onRules={() => undefined} track={() => undefined} onBack={() => undefined} onNext={() => undefined} />);
		expect(html).not.toContain("Skipped questions");
	});
});

describe("skip styling", () => {
	test("the new rules use the colour tokens only: no colour literals, no inline style added by the skip UI", () => {
		const css = readFileSync(join(import.meta.dir, "..", "index.css"), "utf8");
		const block = (sel: string) => css.split("}").find((b) => b.trim().startsWith(sel))!;
		for (const sel of [".skipped {", "button.skip {", ".skipped p {"]) expect([sel, block(sel)]).not.toEqual([sel, undefined]);
		for (const sel of [".skipped {", "button.skip {"]) expect(block(sel)).not.toMatch(/#[0-9a-fA-F]{3,8}|rgb\(|hsl\(/);
		const interview = readFileSync(join(import.meta.dir, "Interview.tsx"), "utf8");
		expect(interview.match(/style=/g)?.length).toBe(1);
	});
});
