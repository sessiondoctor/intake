import { parsePage } from "../scan/parse";
import type { PageFacts } from "../scan/parse";
import { clip, fail, notApplicable, pass, unknown, verdict } from "./finding";
import type { FindingId } from "./copy";
import type { FetchedPage, Finding } from "./types";

export const MAX_BODY = 1_000_000;
export const MIN_TEXT = 200;

const PAGE_IDS: FindingId[] = ["canonical", "open-graph", "structured-data", "business-type", "fact-name", "fact-services", "fact-hours", "fact-phone", "fact-email", "fact-address", "headings", "no-js-text", "alt-text", "contact-route"];

export type PageView = { kind: "ok"; page: FetchedPage; facts: PageFacts } | { kind: "unreadable"; reason: string };

export const pageView = (home: FetchedPage | null): PageView => {
	if (home === null) return { kind: "unreadable", reason: "the home page was not fetched" };
	if (home.status < 200 || home.status > 299) return { kind: "unreadable", reason: `the home page answered with status ${home.status}` };
	if (home.contentType !== "" && !/html/i.test(home.contentType)) return { kind: "unreadable", reason: `the home page is ${clip(home.contentType, 40)}, not a web page` };
	if (home.body.trim() === "") return { kind: "unreadable", reason: "the home page body was empty" };
	const page = { ...home, body: home.body.slice(0, MAX_BODY) };
	return { kind: "ok", page, facts: parsePage(page.body, page.url) };
};

export const unreadableFindings = (reason: string): Finding[] => PAGE_IDS.map((id) => unknown(id, reason));

// The page text is almost empty and scripts are present: the words probably arrive later, so facts cannot be judged.
export const isShell = (facts: PageFacts): boolean => facts.text.length < MIN_TEXT && facts.scripts > 0;

const meta = (facts: PageFacts, key: string): string => facts.metas.find((m) => m.key === key && m.content !== "")?.content ?? "";

export const openGraphFinding = (facts: PageFacts): Finding => {
	const have = ["og:title", "og:description", "og:image"].filter((k) => meta(facts, k) !== "");
	const ok = have.includes("og:title") && have.includes("og:description");
	return verdict("open-graph", ok, have.length > 0 ? `found: ${have.join(", ")}` : "no og tags found");
};

export const canonicalFinding = (facts: PageFacts): Finding => verdict("canonical", facts.canonical !== "", facts.canonical !== "" ? `canonical: ${facts.canonical}` : "no canonical link found");

// ---- structured data

const BUSINESS = new Set(["localbusiness", "organization", "store", "restaurant", "professionalservice", "homeandconstructionbusiness", "healthandbeautybusiness", "foodestablishment", "medicalbusiness", "dentist", "autorepair", "legalservice", "financialservice", "realestateagent", "lodgingbusiness", "sportsactivitylocation", "entertainmentbusiness", "childcare", "emergencyservice", "governmentoffice", "library", "travelagency", "animalshelter", "automotivebusiness", "employmentagency", "internetcafe", "radiostation", "selfstorage", "televisionstation"]);

const MAX_NODES = 2000;
const MAX_DEPTH = 6;

const typesIn = (value: unknown, depth: number, budget: { left: number }): string[] => {
	if (depth > MAX_DEPTH || budget.left-- <= 0 || typeof value !== "object" || value === null) return [];
	if (Array.isArray(value)) return value.flatMap((v) => typesIn(v, depth + 1, budget));
	const o = value as Record<string, unknown>;
	const own = [o["@type"]].flat().filter((t): t is string => typeof t === "string");
	return [...own, ...typesIn(o["@graph"], depth + 1, budget)];
};

export type JsonLdRead = { types: string[]; blocks: number; malformed: number };

export const readJsonLd = (blocks: string[]): JsonLdRead => {
	let malformed = 0;
	const types: string[] = [];
	const budget = { left: MAX_NODES };
	for (const block of blocks) {
		try {
			types.push(...typesIn(JSON.parse(block), 0, budget));
		} catch {
			malformed++;
		}
	}
	return { types: [...new Set(types)], blocks: blocks.length, malformed };
};

export const structuredFinding = (ld: JsonLdRead): Finding => {
	const bad = ld.malformed > 0 ? `; ${ld.malformed} of ${ld.blocks} blocks could not be parsed` : "";
	if (ld.blocks === 0) return fail("structured-data", "no JSON-LD block found");
	return verdict("structured-data", ld.types.length > 0, ld.types.length > 0 ? `types: ${ld.types.join(", ")}${bad}` : `no types read${bad}`);
};

// ---- kind of site, read from structured data only. Anything else stays unclear: never guess upward.

const SOFTWARE = new Set(["softwareapplication", "webapplication", "mobileapplication", "softwaresourcecode"]);
const NOT_A_PLACE = "organization";

export type SiteKind = { kind: "software" | "unclear"; seen: string };

export const UNCLEAR: SiteKind = { kind: "unclear", seen: "" };

// Software only when a software type is named and no type names a shop, office or other business place.
export const siteKind = (ld: JsonLdRead): SiteKind => {
	const lower = (t: string): string => t.toLowerCase();
	const software = ld.types.filter((t) => SOFTWARE.has(lower(t)));
	const places = ld.types.filter((t) => lower(t) !== NOT_A_PLACE && BUSINESS.has(lower(t)));
	return software.length > 0 && places.length === 0 ? { kind: "software", seen: software.join(", ") } : UNCLEAR;
};

// Facts a software site is not expected to carry. A fact that is present still passes with its evidence.
const NOT_EXPECTED_OF_SOFTWARE: FindingId[] = ["fact-hours", "fact-phone", "fact-address"];

export const businessFinding = (ld: JsonLdRead): Finding => {
	const match = ld.types.filter((t) => BUSINESS.has(t.toLowerCase()));
	return verdict("business-type", match.length > 0, match.length > 0 ? `business types: ${match.join(", ")}` : `types found: ${ld.types.length > 0 ? ld.types.join(", ") : "none"}`);
};

// ---- key facts as real text

const word = (w: string): string => `[${w[0].toUpperCase()}${w[0]}]${w.slice(1)}`;
const SUFFIX = ["street", "st", "avenue", "ave", "road", "rd", "boulevard", "blvd", "lane", "ln", "drive", "dr", "court", "ct", "way", "place", "pl", "highway", "hwy", "square", "sq"].map(word).join("|");
const ADDRESS = new RegExp(`\\b\\d{1,5}\\s+(?:[A-Z][A-Za-z.'-]{0,20}\\s+){1,3}(?:${SUFFIX})\\b\\.?|\\b[Pp]\\.?[Oo]\\.?\\s?[Bb]ox\\s+\\d{1,8}\\b`);
const TIME = "\\d{1,2}(?::\\d{2})?\\s?(?:am|pm|a\\.m\\.|p\\.m\\.)";
const HOURS = [
	new RegExp(`\\b(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?\\b[^.\\n]{0,60}?${TIME}`, "i"),
	new RegExp(`\\b${TIME}\\s?(?:to|-|until|till)\\s?${TIME}`, "i"),
	/\bhours?\b[^.\n]{0,40}\d{1,2}:\d{2}/i,
	/\bopen\s+(?:24\s?(?:hours|hrs|\/7)|daily|7\s+days)/i,
];
const SERVICES = /\b(?:services?|what we do|treatments?|products?|menu|pricing|packages?|offerings?|our work)\b/i;

const MAX_SCAN = 100_000;

export const findHours = (text: string): string => {
	for (const re of HOURS) {
		const m = re.exec(text.slice(0, MAX_SCAN));
		if (m) return m[0];
	}
	return "";
};

export const findAddress = (text: string): string => ADDRESS.exec(text.slice(0, MAX_SCAN))?.[0] ?? "";

export const findService = (facts: PageFacts): string => facts.headings.find((h) => SERVICES.test(h)) ?? facts.links.find((l) => SERVICES.test(l.text))?.text ?? "";

const shown = (text: string): string => `"${clip(text, 80)}"`;

export const factFindings = (facts: PageFacts, kind: SiteKind = UNCLEAR): Finding[] => {
	const name = facts.title !== "" ? facts.title : (facts.headings[0] ?? "");
	const phone = facts.phones[0] ?? "";
	const email = facts.emails[0] ?? "";
	const hours = findHours(facts.text);
	const address = findAddress(facts.text);
	const service = findService(facts);
	const row = (id: FindingId, found: string, missing: string): Finding => {
		if (found === "" && kind.kind === "software" && NOT_EXPECTED_OF_SOFTWARE.includes(id)) return notApplicable(id, `site kind: software (${kind.seen} in structured data)`);
		return verdict(id, found !== "", found !== "" ? `found ${shown(found)}` : missing);
	};
	if (isShell(facts)) return (["fact-name", "fact-services", "fact-hours", "fact-phone", "fact-email", "fact-address"] as FindingId[]).map((id) => unknown(id, "the page text is empty until scripts run"));
	return [
		row("fact-name", name, "no page title or heading text"),
		row("fact-services", service, "no heading or link about services"),
		row("fact-hours", hours, "no opening hours in the page text"),
		row("fact-phone", phone, "no phone number in the page text"),
		row("fact-email", email, "no email address in the page text"),
		row("fact-address", address, "no street address in the page text"),
	];
};

// ---- structure and text

export const headingFinding = (facts: PageFacts): Finding => {
	const levels = facts.headingLevels;
	const h1 = levels.filter((l) => l === 1).length;
	const skip = levels.findIndex((l, i) => l > (i === 0 ? 1 : levels[i - 1] + 1));
	const summary = `h1 count ${h1}; levels ${levels.slice(0, 12).join(",") || "none"}`;
	if (h1 !== 1) return fail("headings", summary);
	return verdict("headings", skip < 0, skip < 0 ? summary : `${summary}; a level is skipped at heading ${skip + 1}`);
};

export const textFinding = (facts: PageFacts): Finding => {
	const note = `${facts.text.length} characters of text, ${facts.scripts} script tags`;
	return verdict("no-js-text", facts.text.length >= MIN_TEXT, note);
};

export const altFinding = (facts: PageFacts): Finding => {
	const { total, missingAlt, emptyAlt } = facts.images;
	if (missingAlt > 0) return fail("alt-text", `${missingAlt} of ${total} pictures have no alt attribute`);
	return pass("alt-text", total === 0 ? "no pictures found" : `${total} pictures, ${total - emptyAlt} described, ${emptyAlt} marked as decoration`);
};

// ---- contact route

const CAPTCHA = /g-recaptcha|grecaptcha|recaptcha|h-captcha|hcaptcha|cf-turnstile|turnstile|captcha/i;
const SEARCH_FIELDS = new Set(["q", "s", "search", "query", "keyword", "keywords"]);

export const usableForm = (form: PageFacts["forms"][number]): boolean => {
	if (form.fields.length === 0) return false;
	if (form.fields.every((f) => SEARCH_FIELDS.has(f.toLowerCase()))) return false;
	if (form.fields.some((f) => /pass(word|wd)?$|^pwd$/i.test(f))) return false;
	return !/login|log-in|signin|sign-in|subscribe|newsletter|search/i.test(form.action + " " + form.fields.join(" "));
};

export const contactFinding = (facts: PageFacts, body: string): Finding => {
	const links = [...facts.telLinks.map((t) => `tel ${t}`), ...facts.mailLinks.map((m) => `mailto ${m}`)];
	const forms = facts.forms.filter(usableForm);
	const captcha = CAPTCHA.exec(body.slice(0, MAX_BODY))?.[0] ?? "";
	if (links.length > 0) return pass("contact-route", `link: ${links[0]}${captcha !== "" ? `; a ${captcha} marker is also on the page` : ""}`);
	if (forms.length > 0 && captcha === "") return pass("contact-route", `form with fields: ${forms[0].fields.slice(0, 6).join(", ")}`);
	if (forms.length > 0) return fail("contact-route", `form found, but the page also has a ${captcha} marker`);
	if (isShell(facts)) return unknown("contact-route", "the page text is empty until scripts run");
	return fail("contact-route", captcha !== "" ? `no phone or email link; a ${captcha} marker is on the page` : "no phone link, email link or form found");
};

export const pageFindings = (v: PageView): Finding[] => {
	if (v.kind === "unreadable") return unreadableFindings(v.reason);
	const { facts, page } = v;
	const ld = readJsonLd(facts.jsonLd);
	return [canonicalFinding(facts), openGraphFinding(facts), structuredFinding(ld), businessFinding(ld), ...factFindings(facts, siteKind(ld)), headingFinding(facts), textFinding(facts), altFinding(facts), contactFinding(facts, page.body)];
};
