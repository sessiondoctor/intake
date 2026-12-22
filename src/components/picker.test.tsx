import { describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { packHref, parseGaps } from "../logic/gaps";
import { PACKS, selectPack } from "../packs";
import { NOT_SURE_NOTE, PICKER_CHOICES, chooseAgainHref, needsPicker, pickerFor } from "../packs/picker";
import { Exit, WORKSPACE_EXPLAINER } from "./Exit";
import { GapBanner } from "./GapBanner";
import { Landing } from "./Landing";
import { Picker } from "./Picker";

const noop = () => undefined;

describe("exit workspace paragraph", () => {
	const text = "A workspace keeps these rules for you and lets your agent check with it before it acts. The agent sends what it plans to do, the workspace checks it against your rules, and you approve or decline on a web page. Today this is a rehearsal: nothing is carried out for you, and your agent still does the work. You do not need a workspace to use the downloaded rules.";

	test("the exact approved text sits under the heading, before the form", () => {
		expect(WORKSPACE_EXPLAINER).toBe(text);
		const html = renderToString(<Exit pack={PACKS.shop} profile={PACKS.shop.buildProfile({})} rules={[]} session="s1" track={noop} onBack={noop} />);
		const head = html.indexOf("<h2>Create your workspace (optional)</h2>");
		expect(head).toBeGreaterThan(-1);
		expect(html.indexOf(`<p>${text}</p>`)).toBe(head + "<h2>Create your workspace (optional)</h2>".length);
		expect(html.indexOf(`<p>${text}</p>`)).toBeLessThan(html.indexOf("<form"));
	});
});

describe("picker decision", () => {
	test("no pack, no build default, no kiosk: picker", () => {
		expect(needsPicker("", undefined, false)).toBe(true);
		expect(needsPicker("?gaps=undo", undefined, false)).toBe(true);
		expect(needsPicker("?pack=plumber", undefined, false)).toBe(true);
		expect(needsPicker("?pack=toString", undefined, false)).toBe(true);
		expect(pickerFor("?own=1")).toBe(true);
	});

	test("a valid pack goes to the flow as before", () => {
		expect(needsPicker("?pack=contractor", undefined, false)).toBe(false);
		expect(pickerFor("?pack=site&gaps=undo")).toBe(false);
		expect(selectPack("?pack=contractor").id).toBe("contractor");
	});

	test("a build default or kiosk never shows the picker", () => {
		expect(needsPicker("", "contractor", false)).toBe(false);
		expect(pickerFor("", "contractor")).toBe(false);
		expect(pickerFor("?kiosk=1")).toBe(false);
		expect(pickerFor("?kiosk=1&gaps=undo")).toBe(false);
		expect(selectPack("?kiosk=1").id).toBe("restaurant");
		expect(selectPack("", "contractor").id).toBe("contractor");
	});

	test("an unknown build default does not count as a default", () => {
		expect(needsPicker("", "plumber", false)).toBe(true);
	});

	test("Choose again shows only where the picker could come back", () => {
		expect(chooseAgainHref("?pack=shop", undefined, [])).toBe("?");
		expect(chooseAgainHref("?pack=shop", undefined, ["undo", "records"])).toBe("?gaps=undo,records");
		expect(chooseAgainHref("?pack=shop&kiosk=1", undefined, [])).toBeUndefined();
		expect(chooseAgainHref("?pack=shop", "shop", [])).toBeUndefined();
		expect(needsPicker(chooseAgainHref("?pack=shop", undefined, ["undo"])!.slice(0), undefined, false)).toBe(true);
	});
});

describe("Picker screen", () => {
	const expected: Record<string, string> = {
		restaurant: "Food and drink (restaurant, cafe, bakery)",
		contractor: "Trades and contracting (decks, fences, roofing, renovation, landscaping)",
		site: "Your website, set up so an agent can help",
		software: "A software or product team",
		agency: "An agency or freelancer doing client work",
		shop: "An online shop",
		bookkeeping: "Bookkeeping or accounting",
		property: "Property and rentals",
		appointments: "Appointments (clinic, salon, studio)",
	};

	test("the heading and one labelled link per pack, each to the right id", () => {
		const html = renderToString(<Picker notSure={false} onNotSure={noop} />);
		expect(html).toContain("<h1>What kind of business is this?</h1>");
		expect(PICKER_CHOICES.length).toBe(Object.keys(PACKS).length);
		for (const id of Object.keys(PACKS)) {
			expect(html).toContain(`<a href="?pack=${id}">${expected[id]}</a>`);
		}
		expect(PICKER_CHOICES.map((c) => c.id).sort()).toEqual(Object.keys(PACKS).sort());
		expect(html).toContain("Not sure");
	});

	test("the Not sure note shows only after the choice and the list stays", () => {
		expect(renderToString(<Picker notSure={false} onNotSure={noop} />)).not.toContain(NOT_SURE_NOTE);
		const html = renderToString(<Picker notSure={true} onNotSure={noop} />);
		expect(NOT_SURE_NOTE).toBe("Pick the closest one. You can change it later, and nothing is saved until you answer.");
		expect(html).toContain(NOT_SURE_NOTE);
		for (const label of Object.values(expected)) expect(html).toContain(label);
	});

	test("the gap ids ride on every choice, known ids only", () => {
		const gaps = parseGaps("?gaps=undo,records,bogus");
		const html = renderToString(<Picker gaps={gaps} notSure={false} onNotSure={noop} />);
		for (const id of Object.keys(PACKS)) expect(html).toContain(`href="${packHref(id, gaps).replace("&", "&amp;")}"`);
		expect(html).toContain("?pack=site&amp;gaps=undo,records");
		expect(html).not.toContain("bogus");
	});

	test("the doctor banner text is the same component the flow uses", () => {
		expect(renderToString(<GapBanner missing={[]} />)).toContain("You came from the doctor. These questions cover the gaps it found.");
	});

	test("no placeholder text", () => {
		const html = renderToString(<Picker notSure={true} onNotSure={noop} />);
		expect(html).not.toMatch(/placeholder|todo|lorem|tbd/i);
		expect(/[^\x00-\x7f]/.test(html)).toBe(false);
	});
});

describe("Landing after the picker", () => {
	test("no pack list; the pack wording is the chosen pack", () => {
		const html = renderToString(<Landing pack={PACKS.shop} onStart={noop} hasSaved={false} />);
		expect(html).toContain(PACKS.shop.headline);
		expect(html).not.toContain("Choose yours");
		expect(html).not.toContain("?pack=");
		expect(html).not.toContain("Choose again");
	});

	test("the Choose again link shows when given and points at the picker", () => {
		const html = renderToString(<Landing pack={PACKS.shop} onStart={noop} hasSaved={false} chooseAgain="?gaps=undo" />);
		expect(html).toContain('<a href="?gaps=undo">Not your kind of business? Choose again</a>');
	});
});
