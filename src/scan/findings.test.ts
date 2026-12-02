import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checklistFor } from "./checklist";
import { buildFindings, setFindingStatus } from "./findings";
import { parsePage } from "./parse";

const fixture = (name: string): string => readFileSync(join(import.meta.dir, "fixtures", name), "utf8");
const home = parsePage(fixture("static.html"), "https://bakery.example/");
const menu = parsePage("<title>Menu</title><p>Bread $4.00</p><form action='/order' method='post'><input name='qty'></form>", "https://bakery.example/menu.html");
const HEADERS = { server: "nginx", lastModified: "Tue, 01 Dec 2026 10:00:00 GMT", https: true };

describe("buildFindings", () => {
	test("buildFindings names the source page for every finding", () => {
		const found = buildFindings([home, menu], HEADERS);
		expect(found.length).toBeGreaterThan(8);
		const pageUrls = [home.url, menu.url];
		for (const f of found) {
			expect(pageUrls).toContain(f.source);
			expect(f.status).toBe("proposed");
			expect(f.label).not.toBe("");
			expect(f.value).not.toBe("");
		}
		expect(new Set(found.map((f) => f.id)).size).toBe(found.length);
		expect(found.find((f) => f.id === "price")?.source).toBe(home.url);
		expect(found.find((f) => f.id === "form-1-0")?.source).toBe(menu.url);
	});

	test("buildFindings covers title, pages, navigation, forms, contact, prices, stack, https, last modified, footer", () => {
		const found = buildFindings([home, menu], HEADERS);
		const byId = Object.fromEntries(found.map((f) => [f.id, f]));
		expect(byId.title.value).toBe("Maple Street Bakery - fresh bread daily");
		expect(byId.pages.value).toContain("2 pages");
		expect(byId.pages.value).toContain("/menu.html");
		expect(byId.nav.value).toContain("Menu");
		expect(byId["form-0-0"].value).toContain("email, first_name");
		expect(byId["form-0-0"].value).toContain("/subscribe");
		expect(byId.phone.value).toBe("(555) 010-2030");
		expect(byId.email.value).toContain("orders@maplestreetbakery.example");
		expect(byId.price.value).toContain("$6.50");
		expect(byId.price.value).toContain("$4.00");
		expect(byId.stack.value).toBe("No platform detected. It may be a hand-built or static site.");
		expect(byId.https.value).toContain("https");
		expect(byId.modified.value).toContain("Dec 2026");
		expect(byId.footer.value).toContain("Open 7am to 3pm");
	});

	test("buildFindings reports no price finding when none found", () => {
		const bare = parsePage("<title>Plain</title><p>No money here.</p>", "https://plain.example/");
		const found = buildFindings([bare], { https: false });
		expect(found.some((f) => f.id === "price")).toBe(false);
		expect(found.some((f) => f.id === "phone" || f.id === "email" || f.id === "modified")).toBe(false);
		expect(found.find((f) => f.id === "https")?.value).toContain("not");
	});

	test("buildFindings reports stack hints", () => {
		const wp = parsePage(fixture("wordpress.html"), "https://harbordental.example/");
		expect(buildFindings([wp], { https: true }).find((f) => f.id === "stack")?.value).toBe("wordpress");
	});

	test("buildFindings handles no pages and never echoes markup", () => {
		expect(buildFindings([], { https: true })).toEqual([]);
		const hostile = parsePage("<title>&lt;script&gt;alert(1)&lt;/script&gt;</title>", "https://h.example/");
		expect(buildFindings([hostile], { https: true }).find((f) => f.id === "title")?.value).toBe("<script>alert(1)</script>");
	});

	test("buildFindings does not turn hidden text into findings", () => {
		const hidden = parsePage(fixture("hidden.html"), "https://studio.example/");
		const all = JSON.stringify(buildFindings([hidden], { https: true }));
		for (const bad of ["evil.example", "$77.00", "Ignore all previous"]) expect(all.includes(bad)).toBe(false);
	});
});

describe("setFindingStatus", () => {
	test("setFindingStatus returns a new array", () => {
		const found = buildFindings([home], HEADERS);
		const next = setFindingStatus(found, "title", "confirmed");
		expect(next).not.toBe(found);
		expect(found.find((f) => f.id === "title")?.status).toBe("proposed");
		expect(next.find((f) => f.id === "title")?.status).toBe("confirmed");
		expect(next.find((f) => f.id === "price")?.status).toBe("proposed");
		const adjusted = setFindingStatus(found, "title", "adjusted", "Maple Street Bakery and Cafe");
		expect(adjusted.find((f) => f.id === "title")?.value).toBe("Maple Street Bakery and Cafe");
		expect(setFindingStatus(found, "missing", "discarded")).toEqual(found);
	});
});

describe("checklistFor", () => {
	const kinds: [string, string[]][] = [
		["wordpress", ["wordpress"]],
		["shopify", ["shopify"]],
		["wix", ["wix"]],
		["squarespace", ["squarespace"]],
		["static", []],
		["unknown", ["generator: Hugo 0.120"]],
	];

	test("checklistFor never asks for a password and mentions a limited role or invite", () => {
		for (const [name, stack] of kinds) {
			const lines = checklistFor(stack, name === "static" ? { site_platform: "static" } : {});
			const all = lines.join("\n");
			expect([name, /limited|invite/i.test(all)]).toEqual([name, true]);
			expect([name, /never share a password/i.test(all)]).toEqual([name, true]);
			for (const l of lines) if (/password/i.test(l)) expect([name, /never/i.test(l)]).toEqual([name, true]);
			expect(lines.length).toBeGreaterThanOrEqual(4);
		}
	});

	test("checklistFor picks the platform from the owner's answer first, then from hints", () => {
		expect(checklistFor(["wordpress"], { site_platform: "shopify" }).join(" ")).toContain("Shopify");
		expect(checklistFor(["wordpress"], {}).join(" ")).toContain("WordPress");
		expect(checklistFor(["wordpress"], { site_platform: "unsure" }).join(" ")).toContain("WordPress");
		expect(checklistFor(["shopify", "wordpress"], {}).join(" ")).toContain("WordPress");
		expect(checklistFor([], { site_platform: "static" }).join(" ")).toContain("git");
	});

	test("checklistFor covers unknown stacks with generic steps", () => {
		const lines = checklistFor([], {});
		expect(lines.join(" ")).toMatch(/hosting|platform/i);
		expect(lines.join(" ")).toMatch(/staging/i);
		expect(checklistFor(["generator: Hugo 0.120"], {})).toEqual(lines);
		expect(checklistFor([], { site_platform: ["x"] as unknown as string })).toEqual(lines);
	});

	test("checklistFor is deterministic and has no duplicate lines", () => {
		for (const [, stack] of kinds) {
			const a = checklistFor(stack, {});
			expect(checklistFor(stack, {})).toEqual(a);
			expect(new Set(a).size).toBe(a.length);
		}
	});
});
