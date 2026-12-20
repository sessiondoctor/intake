import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { GapBanner } from "./GapBanner";
import { Landing } from "./Landing";
import { PACKS } from "../packs";

describe("GapBanner", () => {
	test("shows exactly the approved sentence", () => {
		const html = renderToString(<GapBanner missing={[]} />);
		expect(html).toContain("<p>You came from the doctor. These questions cover the gaps it found.</p>");
		expect(html).not.toContain("no question");
	});

	test("adds a plain line, not an error, for a gap the pack has no question for", () => {
		const html = renderToString(<GapBanner missing={["undo"]} />);
		expect(html).toContain("You came from the doctor. These questions cover the gaps it found.");
		expect(html).toContain("This pack has no question yet for: a way to reverse a mistake.");
		expect(html).not.toContain("role=\"alert\"");
		expect(html).not.toContain("error");
	});

	test("the style uses theme colours, so it reads in light and dark, and wraps on small screens", () => {
		const css = readFileSync(join(import.meta.dir, "..", "index.css"), "utf8");
		const rule = css.slice(css.indexOf(".gap-banner {"), css.indexOf("}", css.indexOf(".gap-banner {")));
		expect(rule).toContain("var(--ink)");
		expect(rule).toContain("var(--card)");
		expect(rule).toContain("overflow-wrap");
		expect(rule).not.toMatch(/#[0-9a-f]{3,6}/i);
	});
});

describe("Landing keeps the gaps for the picker", () => {
	test("pack links carry the known gap ids, and only those", () => {
		const html = renderToString(<Landing pack={PACKS.restaurant} gaps={["undo", "records"]} onStart={() => undefined} hasSaved={false} />);
		expect(html).toContain('href="?pack=software&amp;gaps=undo,records"');
		const plain = renderToString(<Landing pack={PACKS.restaurant} onStart={() => undefined} hasSaved={false} />);
		expect(plain).toContain('href="?pack=software"');
	});
});
