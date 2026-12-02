import { parsePage } from "./parse";
import type { PageFacts } from "./parse";
import { parseRobots } from "./robots";
import { BlockedAddressError, assertResolvedSafe, checkUrl } from "./safety";

export const USER_AGENT = "HoodwinkSiteScan/0.1";

export const LIMITS = { maxPages: 11, maxBytes: 1024 * 1024, requestMs: 8000, totalMs: 20000, maxRedirects: 3, robotsBytes: 256 * 1024 } as const;

export type ScanOptions = { allowLoopback?: boolean; maxPages?: number; maxBytes?: number; requestMs?: number; totalMs?: number };

export type ScanHeaders = { server?: string; lastModified?: string; https: boolean };

export type ScanResult = { ok: true; pages: PageFacts[]; truncated: string[]; headers: ScanHeaders } | { ok: false; error: string };

// Known residual risk: the address check (DNS lookup) and the connection (fetch resolves the name again) are two steps.
// A hostile DNS server could answer with a public address first and a private one second (DNS rebinding).
// This is not fully closed. It is acceptable for local use only. Close it (connect to the checked address) before any hosted use.

class ScanError extends Error {}

const MESSAGES = {
	blocked: "That address is not public, so it cannot be scanned.",
	unreachable: "Could not reach that site.",
	notFound: "That site name could not be found. Check the spelling.",
	timeout: "The site took too long to answer.",
	redirects: "That site redirected too many times.",
	notHtml: "That address did not return a web page.",
} as const;

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const ASSET = /\.(?:pdf|jpe?g|png|gif|webp|svg|ico|bmp|zip|gz|mp3|mp4|mov|avi|css|js|xml|json|woff2?|ttf)$/i;

const siteKey = (u: URL): string => `${u.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase().replace(/^www\./, "")}:${u.port}`;

export const sameSite = (a: URL, b: URL): boolean => siteKey(a) === siteKey(b);

export const pickLinks = (links: { href: string }[], home: URL, max: number): string[] => {
	const seen = new Set<string>([siteKey(home) + home.pathname + home.search]);
	const picked: string[] = [];
	for (const { href } of links) {
		if (picked.length >= max) break;
		let u: URL;
		try {
			u = new URL(href);
		} catch {
			continue;
		}
		if ((u.protocol !== "http:" && u.protocol !== "https:") || !sameSite(u, home) || ASSET.test(u.pathname)) continue;
		const key = siteKey(u) + u.pathname + u.search;
		if (seen.has(key)) continue;
		seen.add(key);
		picked.push(u.href);
	}
	return picked;
};

type Budget = { allowLoopback: boolean; maxBytes: number; requestMs: number; total: AbortSignal };

type Fetched = { url: URL; status: number; contentType: string; headers: Headers; text: string; truncated: boolean };

const decoder = (contentType: string): TextDecoder => {
	const label = /charset\s*=\s*"?([\w.:-]+)/i.exec(contentType)?.[1] ?? "utf-8";
	try {
		return new TextDecoder(label);
	} catch {
		return new TextDecoder("utf-8");
	}
};

const readCapped = async (res: Response, max: number): Promise<{ text: string; truncated: boolean }> => {
	const reader = res.body?.getReader();
	if (!reader) return { text: "", truncated: false };
	const chunks: Uint8Array[] = [];
	let total = 0;
	let truncated = false;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		const room = max - total;
		if (value.byteLength >= room) {
			chunks.push(value.subarray(0, room));
			total += room;
			truncated = true;
			await reader.cancel().catch(() => undefined);
			break;
		}
		chunks.push(value);
		total += value.byteLength;
	}
	return { text: decoder(res.headers.get("content-type") ?? "").decode(Buffer.concat(chunks)), truncated };
};

// Every hop is checked: URL rules, then every address the name resolves to. Redirects are followed by hand.
const fetchChecked = async (start: string, b: Budget, wantBody: (contentType: string) => boolean, maxBytes: number): Promise<Fetched> => {
	let next = start;
	for (let hop = 0; hop <= LIMITS.maxRedirects; hop++) {
		const checked = checkUrl(next, b.allowLoopback);
		if (!checked.ok) throw new ScanError(hop === 0 ? checked.reason : MESSAGES.blocked);
		const url = checked.url;
		await assertResolvedSafe(url.hostname, b.allowLoopback);
		const signal = AbortSignal.any([b.total, AbortSignal.timeout(b.requestMs)]);
		const res = await fetch(url, { redirect: "manual", signal, headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml,text/plain;q=0.8" } });
		const location = res.headers.get("location");
		if (REDIRECTS.has(res.status) && location) {
			await res.body?.cancel().catch(() => undefined);
			try {
				next = new URL(location, url).href;
			} catch {
				throw new ScanError(MESSAGES.unreachable);
			}
			continue;
		}
		const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
		if (res.status >= 400 || !wantBody(contentType)) {
			await res.body?.cancel().catch(() => undefined);
			return { url, status: res.status, contentType, headers: res.headers, text: "", truncated: false };
		}
		const body = await readCapped(res, maxBytes);
		return { url, status: res.status, contentType, headers: res.headers, ...body };
	}
	throw new ScanError(MESSAGES.redirects);
};

const isHtml = (contentType: string): boolean => /^(text\/html|application\/xhtml\+xml)\b/.test(contentType);

const explain = (e: unknown): string => {
	if (e instanceof ScanError) return e.message;
	if (e instanceof BlockedAddressError) return MESSAGES.blocked;
	const name = (e as { name?: string })?.name;
	const code = (e as { code?: string })?.code;
	if (name === "TimeoutError" || name === "AbortError") return MESSAGES.timeout;
	if (code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "ENODATA") return MESSAGES.notFound;
	return MESSAGES.unreachable;
};

const plain = (v: string | null): string | undefined => {
	const t = (v ?? "").replace(/[^\x20-\x7E]/g, "").trim().slice(0, 100);
	return t === "" ? undefined : t;
};

const robotsFor = async (home: URL, b: Budget): Promise<(path: string) => boolean> => {
	try {
		const r = await fetchChecked(new URL("/robots.txt", home).href, b, () => true, LIMITS.robotsBytes);
		return r.status < 400 ? parseRobots(r.text, USER_AGENT) : () => true;
	} catch {
		return () => true;
	}
};

export const scanSite = async (raw: string, opts: ScanOptions = {}): Promise<ScanResult> => {
	const maxPages = Math.max(1, Math.floor(opts.maxPages ?? LIMITS.maxPages));
	const b: Budget = {
		allowLoopback: opts.allowLoopback ?? process.env.SCAN_ALLOW_LOOPBACK === "1",
		maxBytes: opts.maxBytes ?? LIMITS.maxBytes,
		requestMs: opts.requestMs ?? LIMITS.requestMs,
		total: AbortSignal.timeout(opts.totalMs ?? LIMITS.totalMs),
	};
	try {
		const first = checkUrl(raw, b.allowLoopback);
		if (!first.ok) return { ok: false, error: first.reason };
		const home = await fetchChecked(first.url.href, b, isHtml, b.maxBytes);
		if (home.status >= 400 || !isHtml(home.contentType)) return { ok: false, error: MESSAGES.notHtml };
		const pages: PageFacts[] = [parsePage(home.text, home.url.href)];
		const truncated: string[] = home.truncated ? [home.url.href] : [];
		const headers: ScanHeaders = { server: plain(home.headers.get("server")), lastModified: plain(home.headers.get("last-modified")), https: home.url.protocol === "https:" };

		const wanted = pickLinks(pages[0].links, home.url, maxPages - 1);
		const allowed = wanted.length > 0 ? await robotsFor(home.url, b) : () => true;
		for (const href of wanted) {
			const u = new URL(href);
			if (!allowed(u.pathname + u.search)) continue;
			try {
				const page = await fetchChecked(href, b, isHtml, b.maxBytes);
				if (page.status >= 400 || !isHtml(page.contentType) || !sameSite(page.url, home.url)) continue;
				pages.push(parsePage(page.text, page.url.href));
				if (page.truncated) truncated.push(page.url.href);
			} catch {
				if (b.total.aborted) break;
			}
		}
		return { ok: true, pages, truncated, headers };
	} catch (e) {
		return { ok: false, error: explain(e) };
	}
};
