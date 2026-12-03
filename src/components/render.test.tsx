import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { Findings } from "./Findings";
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
