import { HTMLElement, NodeType, parse } from "node-html-parser";
import type { Node } from "node-html-parser";

export type PageFacts = {
	url: string;
	title: string;
	headings: string[];
	links: { href: string; text: string }[];
	forms: { action: string; method: string; fields: string[] }[];
	phones: string[];
	emails: string[];
	prices: string[];
	stackHints: string[];
	headerText: string;
	footerText: string;
};

const MAX_LINKS = 500;
const MAX_HEADINGS = 20;
const MAX_FORMS = 20;
const MAX_FIELDS = 30;
const MAX_FOUND = 20;
const MAX_TEXT = 300;
const MAX_DEPTH = 400;

const NEVER_VISIBLE = new Set(["head", "script", "style", "noscript", "template", "iframe", "object", "embed", "svg", "title", "meta", "link"]);
const NOT_A_FIELD = new Set(["hidden", "submit", "button", "reset", "image"]);

// zero-width, bidi controls, soft hyphen, BOM, Unicode tag characters, and control characters
const INVISIBLE = /[­͏؜ᅟᅠ឴឵᠋-᠎​-‏‪-‮⁠-⁯ㅤ︀-️﻿ﾠ]|\uDB40[\uDC00-\uDFFF]|[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

const ZERO = String.raw`0(?:\.0*)?(?:px|em|rem|pt|%)?`;
const END = String.raw`\s*(?:;|$|!)`;

const HIDING_STYLE = [
	/display\s*:\s*none/i,
	/visibility\s*:\s*(hidden|collapse)/i,
	/opacity\s*:\s*0(\.0*)?\s*(;|$|!)/i,
	new RegExp(String.raw`font-size\s*:\s*${ZERO}${END}`, "i"),
	new RegExp(String.raw`(?:^|;)\s*(?:max-)?height\s*:\s*${ZERO}${END}[^]*overflow\s*:\s*hidden|overflow\s*:\s*hidden[^]*(?:^|;)\s*(?:max-)?height\s*:\s*${ZERO}${END}`, "i"),
	/(left|right|top|bottom|text-indent)\s*:\s*-\d{4,}/i,
	/clip-path\s*:\s*inset\(\s*50%\s*\)/i,
];

const zeroBox = (style: string): boolean =>
	new RegExp(String.raw`(?:^|;)\s*width\s*:\s*${ZERO}${END}`, "i").test(style) && new RegExp(String.raw`(?:^|;)\s*height\s*:\s*${ZERO}${END}`, "i").test(style);

const clean = (s: string): string => s.replace(INVISIBLE, "").replace(/\s+/g, " ").trim();

const cut = (s: string, max = MAX_TEXT): string => (s.length > max ? s.slice(0, max) : s);

const isElement = (n: Node): n is HTMLElement => n.nodeType === NodeType.ELEMENT_NODE;

const hiddenSelf = (el: HTMLElement): boolean => {
	const tag = el.rawTagName?.toLowerCase() ?? "";
	if (NEVER_VISIBLE.has(tag)) return true;
	const a = el.attributes;
	if (el.hasAttribute("hidden")) return true;
	if ((a["aria-hidden"] ?? "").toLowerCase() === "true") return true;
	if (tag === "input" && (a.type ?? "").toLowerCase() === "hidden") return true;
	const style = a.style ?? "";
	return style !== "" && (HIDING_STYLE.some((re) => re.test(style)) || zeroBox(style));
};

// Visible nodes in document order. Hidden subtrees are skipped whole. Iterative, so deep markup cannot overflow the stack.
function* visible(root: HTMLElement): Generator<Node> {
	const stack: Node[] = [...root.childNodes].reverse();
	while (stack.length > 0) {
		const n = stack.pop()!;
		if (isElement(n)) {
			if (hiddenSelf(n)) continue;
			yield n;
			for (let i = n.childNodes.length - 1; i >= 0; i--) stack.push(n.childNodes[i]);
		} else if (n.nodeType === NodeType.TEXT_NODE) yield n;
	}
}

const textOf = (el: HTMLElement): string => {
	const parts: string[] = [];
	for (const n of visible(el)) if (!isElement(n)) parts.push(n.text);
	return clean(parts.join(" "));
};

const resolve = (href: string | undefined, base: string): string | null => {
	if (href === undefined) return null;
	try {
		const u = new URL(href.trim(), base);
		if (u.protocol !== "http:" && u.protocol !== "https:") return null;
		u.hash = "";
		return u.href;
	} catch {
		return null;
	}
};

const safeDecode = (s: string): string => {
	try {
		return decodeURIComponent(s);
	} catch {
		return s;
	}
};

const VOID_OR_IMPLIED = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr", "p", "li", "td", "th", "tr", "dt", "dd", "option", "thead", "tbody", "tfoot"]);

// The parser is quadratic on very deep nesting, so markup deeper than MAX_DEPTH is cut off before parsing. Linear scan.
export const limitDepth = (html: string, max = MAX_DEPTH): string => {
	const tag = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)[^>]*>/g;
	let depth = 0;
	for (let m = tag.exec(html); m !== null; m = tag.exec(html)) {
		const name = m[2].toLowerCase();
		if (VOID_OR_IMPLIED.has(name) || m[0].endsWith("/>")) continue;
		depth = m[1] === "/" ? Math.max(0, depth - 1) : depth + 1;
		if (depth > max) return html.slice(0, m.index);
	}
	return html;
};

const unique = <T>(items: T[], max: number): T[] => [...new Set(items)].slice(0, max);

const PHONE = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)\s?|\d{2,4}[\s.-])\d{3,4}[\s.-]\d{3,4}/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const PRICE = /[$€£¥]\s?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?/g;

const TEL_VALUE = /^\+?[\d\s().-]{6,}$/;

const found = (re: RegExp, s: string): string[] => unique(s.match(re) ?? [], MAX_FOUND).map((m) => m.trim());

const hintsOf = (root: HTMLElement): string[] => {
	const hints: string[] = [];
	const add = (h: string) => hints.includes(h) || hints.push(h);
	const urls = root.querySelectorAll("script[src], link[href], img[src], iframe[src], a[href]").map((e) => (e.getAttribute("src") ?? e.getAttribute("href") ?? "").toLowerCase());
	const generator = clean(root.querySelector('meta[name="generator" i]')?.getAttribute("content") ?? "");
	const inline = root.querySelectorAll("script:not([src])").map((s) => s.rawText.slice(0, 2000)).join(" ");
	if (/wordpress/i.test(generator) || urls.some((u) => u.includes("/wp-content/") || u.includes("/wp-includes/"))) add("wordpress");
	if (urls.some((u) => u.includes("cdn.shopify.com")) || /\bShopify\.(theme|shop|routes)\b/.test(inline)) add("shopify");
	if (/wix\.com/i.test(generator) || urls.some((u) => u.includes("wixstatic.com") || u.includes("parastorage.com"))) add("wix");
	if (/squarespace/i.test(generator) || urls.some((u) => u.includes("squarespace.com") || u.includes("sqspcdn.com"))) add("squarespace");
	if (generator !== "" && hints.length === 0) add(`generator: ${cut(generator, 80)}`);
	return hints;
};

export const parsePage = (html: string, baseUrl: string): PageFacts => {
	const root = parse(limitDepth(html), { comment: false });
	const links: { href: string; text: string }[] = [];
	const seen = new Set<string>();
	const headings: string[] = [];
	const forms: PageFacts["forms"] = [];
	const body: string[] = [];
	const mailLinks: string[] = [];
	const telLinks: string[] = [];
	let headerText = "";
	let footerText = "";

	for (const n of visible(root)) {
		if (!isElement(n)) {
			body.push(n.text);
			continue;
		}
		const tag = n.rawTagName.toLowerCase();
		if (tag === "a") {
			const raw = (n.getAttribute("href") ?? "").trim();
			const scheme = /^(mailto|tel):(.*)$/i.exec(raw);
			if (scheme) (scheme[1].toLowerCase() === "mailto" ? mailLinks : telLinks).push(clean(safeDecode(scheme[2].split("?")[0]).slice(0, 100)));
			const href = links.length < MAX_LINKS && !raw.startsWith("#") ? resolve(raw, baseUrl) : null;
			if (href && !seen.has(href)) {
				seen.add(href);
				links.push({ href, text: cut(textOf(n), 100) });
			}
		} else if (/^h[1-3]$/.test(tag) && headings.length < MAX_HEADINGS) {
			const t = textOf(n);
			if (t !== "") headings.push(cut(t, 200));
		} else if (tag === "form" && forms.length < MAX_FORMS) {
			const fields = [...visible(n)].filter(isElement).filter((e) => ["input", "select", "textarea"].includes(e.rawTagName.toLowerCase()) && !NOT_A_FIELD.has((e.getAttribute("type") ?? "").toLowerCase()));
			const names = fields.map((e) => cut(clean(e.getAttribute("name") ?? ""), 60)).filter((s) => s !== "");
			const method = (n.getAttribute("method") ?? "get").trim().toLowerCase() === "post" ? "post" : "get";
			forms.push({ action: resolve(n.getAttribute("action") ?? "", baseUrl) ?? "", method, fields: unique(names, MAX_FIELDS) });
		} else if (tag === "header" && headerText === "") headerText = cut(textOf(n));
		else if (tag === "footer" && footerText === "") footerText = cut(textOf(n));
	}

	const text = clean(body.join(" "));
	const phones = unique([...found(PHONE, text), ...telLinks.filter((t) => TEL_VALUE.test(t))], MAX_FOUND);
	const withoutPhones = phones.reduce((s, p) => s.split(p).join(" "), text);
	return {
		url: baseUrl,
		title: cut(clean(root.querySelector("title")?.text ?? ""), 200),
		headings,
		links,
		forms,
		phones,
		emails: unique([...found(EMAIL, text), ...mailLinks.filter((m) => new RegExp(`^${EMAIL.source}$`).test(m))], MAX_FOUND),
		prices: found(PRICE, withoutPhones),
		stackHints: hintsOf(root),
		headerText,
		footerText,
	};
};
