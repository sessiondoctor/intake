import { Parser } from "htmlparser2";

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
	text: string;
	headingLevels: number[];
	metas: { key: string; content: string }[];
	canonical: string;
	jsonLd: string[];
	images: { total: number; missingAlt: number; emptyAlt: number };
	scripts: number;
	telLinks: string[];
	mailLinks: string[];
};

const MAX_LINKS = 500;
const MAX_HEADINGS = 20;
const MAX_FORMS = 20;
const MAX_FIELDS = 30;
const MAX_FOUND = 20;
const MAX_TEXT = 300;
const MAX_STYLE = 1000;
const MAX_TEXT_SCAN = 2000;
const MAX_COLLECTORS = 8;
const MAX_URLS = 3000;
const MAX_PAGE_TEXT = 100000;
const MAX_LEVELS = 200;
const MAX_METAS = 60;
const MAX_JSON_LD = 10;
const MAX_JSON_LD_BLOCK = 100000;
const MAX_INLINE_SCRIPT = 8000;
// Open elements the parser may hold at once. Beyond this the page is cut: the parser keeps its own stack of open
// elements and is quadratic in its depth, and the closer search below is linear in it, so depth is the one cost to bound.
export const MAX_DEPTH = 400;
// Tags read before the page is cut. A real page has a few thousand; a page of tiny tags costs about 3 microseconds each.
export const MAX_TAGS = 20000;

const NEVER_VISIBLE = new Set(["head", "script", "style", "noscript", "template", "iframe", "object", "embed", "svg", "title", "meta", "link"]);
const NOT_A_FIELD = new Set(["hidden", "submit", "button", "reset", "image"]);
const FIELD_TAGS = new Set(["input", "select", "textarea"]);

// zero-width and bidi controls, soft hyphen, variation selectors, BOM, Unicode tag characters, and control characters
const INVISIBLE_RANGES: [number, number][] = [[0xad, 0xad], [0x34f, 0x34f], [0x61c, 0x61c], [0x115f, 0x1160], [0x17b4, 0x17b5], [0x180b, 0x180e], [0x200b, 0x200f], [0x202a, 0x202e], [0x2060, 0x206f], [0x3164, 0x3164], [0xfe00, 0xfe0f], [0xfeff, 0xfeff], [0xffa0, 0xffa0]];
const INVISIBLE = new RegExp("[" + INVISIBLE_RANGES.map(([a, b]) => String.fromCharCode(a) + "-" + String.fromCharCode(b)).join("") + "]|" + String.fromCharCode(0xdb40) + "[" + String.fromCharCode(0xdc00) + "-" + String.fromCharCode(0xdfff) + "]|[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]", "g");

const COMMENTS = /\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\//g; // linear: no backtracking over what it has matched

// A number with a unit (or none). Only the leading number matters here.
const num = (v: string): number => {
	const m = /^[+-]?(?:\d+\.?\d*|\.\d+)/.exec(v);
	return m ? Number(m[0]) : Number.NaN;
};

// Declarations are read one at a time (split on ;, then on the first :), so no pattern ever runs over the whole style text.
// Hiding is judged on the last value given for each property. Best effort: class rules in a stylesheet are not visible here.
const HIDING_WORDS = /display|visib|opac|font|height|width|left|right|top|bottom|indent|clip|transform|color/i;

const OFFSCREEN = new Set(["left", "right", "top", "bottom", "text-indent"]);

const tinyFont = (value: string): boolean => {
	const m = /^([+-]?(?:\d+\.?\d*|\.\d+))\s*(px|pt|em|rem|%)?$/.exec(value);
	if (!m) return false;
	const n = Number(m[1]);
	return m[2] === "em" || m[2] === "rem" ? n < 0.2 : m[2] === "%" ? n < 20 : n < 2;
};

export const hidingStyle = (style: string): boolean => {
	if (!HIDING_WORDS.test(style)) return false; // quick exit for the common style that cannot hide anything
	// Fail safe: every declaration counts on its own. A later declaration (display:block) or !important does not undo an
	// earlier hiding one, because the browser may well keep the hiding one.
	let heightZero = false;
	let widthZero = false;
	let overflowHidden = false;
	for (const part of style.includes("/*") ? style.replace(COMMENTS, "").split(";") : style.split(";")) {
		const i = part.indexOf(":");
		if (i <= 0) continue;
		const prop = part.slice(0, i).trim().toLowerCase();
		const value = part.slice(i + 1).replace(/!\s*important/i, "").trim().toLowerCase();
		if (prop === "display" && value === "none") return true;
		if (prop === "visibility" && (value === "hidden" || value === "collapse")) return true;
		if (prop === "opacity" && num(value) < 0.05) return true;
		if (prop === "font-size" && tinyFont(value)) return true;
		if (prop === "color" && value === "transparent") return true;
		if (prop === "clip-path" && /^inset\(\s*50%/.test(value)) return true;
		if (prop === "clip" && /^rect\(\s*0(px)?[\s,]+0(px)?[\s,]+0(px)?[\s,]+0/.test(value)) return true;
		if (prop === "transform" && /^scale\(\s*0\s*\)/.test(value)) return true;
		if (OFFSCREEN.has(prop) && num(value) <= -500) return true;
		if (prop === "overflow" && value === "hidden") overflowHidden = true;
		if ((prop === "height" || prop === "max-height") && num(value) === 0) heightZero = true;
		if (prop === "width" && num(value) === 0) widthZero = true;
	}
	return (heightZero && overflowHidden) || (widthZero && heightZero);
};

const clean = (s: string): string => s.replace(INVISIBLE, "").replace(/\s+/g, " ").trim();

const cut = (s: string, max = MAX_TEXT): string => (s.length > max ? s.slice(0, max) : s);

type Attribs = { [name: string]: string };

const attr = (a: Attribs, name: string): string | undefined => (Object.hasOwn(a, name) ? a[name] : undefined);

const hiddenSelf = (tag: string, a: Attribs): boolean => {
	if (NEVER_VISIBLE.has(tag)) return true;
	if (Object.hasOwn(a, "hidden")) return true;
	if ((attr(a, "aria-hidden") ?? "").toLowerCase() === "true") return true;
	if (tag === "input" && (attr(a, "type") ?? "").toLowerCase() === "hidden") return true;
	const style = attr(a, "style") ?? "";
	if (style.length > MAX_STYLE) return true; // fail closed; also keeps the style patterns off huge input
	return style !== "" && hidingStyle(style);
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

const unique = <T>(items: T[], max: number): T[] => [...new Set(items)].slice(0, max);

const PHONE = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)\s?|\d{2,4}[\s.-])\d{3,4}[\s.-]\d{3,4}/g;
const PRICE = /[$€£¥]\s?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?/g;
const TEL_VALUE = /^\+?[\d\s().-]{6,}$/;
const LOCAL_CHAR = /[A-Za-z0-9._%+-]/;
const DOMAIN_CHAR = /[A-Za-z0-9.-]/;

// Walks out from each "@" with fixed limits, so hostile text cannot make it slow (a regex over the whole text could).
export const findEmails = (text: string): string[] => {
	const out: string[] = [];
	for (let at = text.indexOf("@"); at >= 0 && out.length < MAX_FOUND * 4; at = text.indexOf("@", at + 1)) {
		let from = at;
		while (from > 0 && at - from < 64 && LOCAL_CHAR.test(text[from - 1])) from--;
		let to = at + 1;
		while (to < text.length && to - at < 254 && DOMAIN_CHAR.test(text[to])) to++;
		const domain = text.slice(at + 1, to).replace(/[.-]+$/, "");
		const labels = domain.split(".");
		const valid = labels.length >= 2 && labels.every((l) => l !== "" && !l.startsWith("-") && !l.endsWith("-")) && /^[A-Za-z]{2,}$/.test(labels[labels.length - 1]);
		if (from < at && valid) out.push(text.slice(from, at) + "@" + domain);
	}
	return out;
};

const found = (re: RegExp, s: string): string[] => unique(s.match(re) ?? [], MAX_FOUND).map((m) => m.trim());

const hintsOf = (generatorRaw: string, urls: string[], inline: string): string[] => {
	const hints: string[] = [];
	const add = (h: string) => hints.includes(h) || hints.push(h);
	const generator = clean(generatorRaw);
	if (/wordpress/i.test(generator) || urls.some((u) => u.includes("/wp-content/") || u.includes("/wp-includes/"))) add("wordpress");
	if (urls.some((u) => u.includes("cdn.shopify.com")) || /\bShopify\.(theme|shop|routes)\b/.test(inline)) add("shopify");
	if (/wix\.com/i.test(generator) || urls.some((u) => u.includes("wixstatic.com") || u.includes("parastorage.com"))) add("wix");
	if (/squarespace/i.test(generator) || urls.some((u) => u.includes("squarespace.com") || u.includes("sqspcdn.com"))) add("squarespace");
	if (generator !== "" && hints.length === 0) add(`generator: ${cut(generator, 80)}`);
	return hints;
};

// A stack entry mirrors one open element of the parser. Text goes to the collectors that are open at that moment.
type Entry = {
	tag: string;
	hidden: boolean;
	collect?: { kind: "heading" | "link" | "header" | "footer"; parts: string[]; length: number; link?: { href: string; text: string } };
	form?: { action: string; method: string; fields: string[] };
	inlineScript?: boolean;
	jsonLd?: boolean;
};

export const parsePage = (html: string, baseUrl: string): PageFacts => {
	const stack: Entry[] = [];
	const collectors: NonNullable<Entry["collect"]>[] = [];
	const openForms: NonNullable<Entry["form"]>[] = [];
	const links: { href: string; text: string }[] = [];
	const seen = new Set<string>();
	const rawSeen = new Set<string>(); // the same written link is resolved once
	const headings: string[] = [];
	const forms: PageFacts["forms"] = [];
	const body: string[] = [];
	const mailLinks: string[] = [];
	const telLinks: string[] = [];
	const urls: string[] = [];
	let headerText = "";
	let footerText = "";
	let titleText = "";
	let generator = "";
	let inline = "";
	let pending = "";
	const levels: number[] = [];
	const metas: PageFacts["metas"] = [];
	const jsonLd: string[] = [];
	const images = { total: 0, missingAlt: 0, emptyAlt: 0 };
	let canonical = "";
	let scripts = 0;
	let stopped = false;
	let tags = 0;
	let parser: Parser | undefined;

	const flush = () => {
		if (pending === "") return;
		const t = pending;
		pending = "";
		const top = stack[stack.length - 1];
		if (top?.tag === "title" && titleText === "" && !stack.some((e) => e.tag === "svg")) titleText = t;
		if (top?.inlineScript && inline.length < MAX_INLINE_SCRIPT) inline += t.slice(0, MAX_INLINE_SCRIPT - inline.length) + " ";
		if (top?.jsonLd && jsonLd.length > 0) {
			const at = jsonLd.length - 1;
			jsonLd[at] += t.slice(0, MAX_JSON_LD_BLOCK - jsonLd[at].length);
		}
		if (top?.hidden) return;
		body.push(t);
		for (const c of collectors) {
			if (c.length >= MAX_TEXT_SCAN) continue;
			const piece = t.slice(0, MAX_TEXT_SCAN - c.length);
			c.parts.push(piece);
			c.length += piece.length;
		}
	};

	const stop = () => {
		stopped = true;
		parser?.pause();
	};

	const finish = (e: Entry) => {
		const c = e.collect;
		if (c) {
			collectors.splice(collectors.lastIndexOf(c), 1);
			const t = clean(c.parts.join(" "));
			if (c.kind === "link" && c.link) c.link.text = cut(t, 100);
			else if (c.kind === "heading" && t !== "" && headings.length < MAX_HEADINGS) headings.push(cut(t, 200));
			else if (c.kind === "header" && headerText === "") headerText = cut(t);
			else if (c.kind === "footer" && footerText === "") footerText = cut(t);
		}
		if (e.form) openForms.splice(openForms.lastIndexOf(e.form), 1);
	};

	const open = (tag: string, a: Attribs, entry: Entry) => {
		const raw = (attr(a, "href") ?? "").trim();
		if (/^h[1-6]$/.test(tag) && levels.length < MAX_LEVELS) levels.push(Number(tag[1]));
		if (tag === "img") {
			images.total++;
			const alt = attr(a, "alt");
			if (alt === undefined) images.missingAlt++;
			else if (clean(alt) === "") images.emptyAlt++;
		}
		if (tag === "a") {
			const scheme = /^(mailto|tel):(.*)$/i.exec(raw);
			if (scheme) (scheme[1].toLowerCase() === "mailto" ? mailLinks : telLinks).push(clean(safeDecode(scheme[2].split("?")[0]).slice(0, 100)));
			const again = rawSeen.has(raw);
			if (!again && rawSeen.size < MAX_LINKS * 4) rawSeen.add(raw);
			const href = !again && links.length < MAX_LINKS && !raw.startsWith("#") ? resolve(raw, baseUrl) : null;
			if (href && !seen.has(href)) {
				seen.add(href);
				const link = { href, text: "" };
				links.push(link);
				if (collectors.length < MAX_COLLECTORS) collectors.push((entry.collect = { kind: "link", parts: [], length: 0, link }));
			}
		} else if (/^h[1-3]$/.test(tag)) {
			if (headings.length < MAX_HEADINGS && collectors.length < MAX_COLLECTORS) collectors.push((entry.collect = { kind: "heading", parts: [], length: 0 }));
		} else if (tag === "form") {
			if (forms.length < MAX_FORMS) {
				const form = { action: resolve(attr(a, "action") ?? "", baseUrl) ?? "", method: (attr(a, "method") ?? "get").trim().toLowerCase() === "post" ? "post" : "get", fields: [] as string[] };
				forms.push(form);
				openForms.push((entry.form = form));
			}
		} else if (tag === "header" || tag === "footer") {
			if (collectors.length < MAX_COLLECTORS) collectors.push((entry.collect = { kind: tag, parts: [], length: 0 }));
		} else if (FIELD_TAGS.has(tag)) {
			const form = openForms[openForms.length - 1];
			const name = cut(clean(attr(a, "name") ?? ""), 60);
			if (form && name !== "" && form.fields.length < MAX_FIELDS && !form.fields.includes(name) && !NOT_A_FIELD.has((attr(a, "type") ?? "").toLowerCase())) form.fields.push(name);
		}
	};

	const handler = {
		onparserinit: (p: Parser) => {
			parser = p;
		},
		ontext: (t: string) => {
			if (!stopped) pending += t;
		},
		onopentag: (tag: string, a: Attribs) => {
			if (stopped) return;
			flush();
			if (stack.length >= MAX_DEPTH || ++tags > MAX_TAGS) return stop();
			const parentHidden = stack.length > 0 && stack[stack.length - 1].hidden;
			const self = hiddenSelf(tag, a);
			const entry: Entry = { tag, hidden: parentHidden || self };
			// hints come from the markup itself, hidden or not
			if (urls.length < MAX_URLS && (tag === "script" || tag === "link" || tag === "img" || tag === "iframe" || tag === "a")) urls.push((attr(a, "src") ?? attr(a, "href") ?? "").slice(0, 300).toLowerCase());
			if (tag === "meta" && generator === "" && (attr(a, "name") ?? "").toLowerCase() === "generator") generator = (attr(a, "content") ?? "").slice(0, 300);
			if (tag === "script") scripts++;
			if (tag === "script" && attr(a, "src") === undefined) entry.inlineScript = true;
			if (tag === "script" && (attr(a, "type") ?? "").trim().toLowerCase() === "application/ld+json" && jsonLd.length < MAX_JSON_LD) {
				entry.jsonLd = true;
				jsonLd.push("");
			}
			if (tag === "meta" && metas.length < MAX_METAS) {
				const key = (attr(a, "property") ?? attr(a, "name") ?? "").trim().toLowerCase();
				if (key !== "") metas.push({ key, content: cut(clean(attr(a, "content") ?? ""), 300) });
			}
			if (tag === "link" && canonical === "" && (attr(a, "rel") ?? "").toLowerCase().split(/\s+/).includes("canonical")) canonical = resolve(attr(a, "href"), baseUrl) ?? "";
			// an element counts only if it is visible itself and so are all of its ancestors; form fields count even when the field itself is a hidden type only if shown
			if (!entry.hidden) open(tag, a, entry);
			stack.push(entry);
		},
		onclosetag: () => {
			if (stopped) return;
			flush();
			const e = stack.pop();
			if (e) finish(e);
		},
	};

	const p = new Parser(handler);
	p.write(html);
	if (!stopped) p.end();
	flush();
	while (stack.length > 0) finish(stack.pop()!);

	const text = clean(body.join(" "));
	const phones = unique([...found(PHONE, text), ...telLinks.filter((t) => TEL_VALUE.test(t))], MAX_FOUND);
	const withoutPhones = phones.reduce((s, ph) => s.split(ph).join(" "), text);
	return {
		url: baseUrl,
		title: cut(clean(titleText), 200),
		headings,
		links,
		forms,
		phones,
		emails: unique([...findEmails(text), ...mailLinks.flatMap(findEmails)], MAX_FOUND),
		prices: found(PRICE, withoutPhones),
		stackHints: hintsOf(generator, urls, inline),
		headerText,
		footerText,
		text: cut(text, MAX_PAGE_TEXT),
		headingLevels: levels,
		metas,
		canonical,
		jsonLd,
		images,
		scripts,
		telLinks: unique(telLinks.filter((t) => TEL_VALUE.test(t)), MAX_FOUND),
		mailLinks: unique(mailLinks.flatMap(findEmails), MAX_FOUND),
	};
};
