import { request as httpRequest } from "node:http";
import type { IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";
import { pipeline } from "node:stream";
import type { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { decodeBody } from "./charset";
import { parsePage } from "./parse";
import type { PageFacts } from "./parse";
import { parseRobots } from "./robots";
import { BlockedAddressError, NOT_SCANNABLE, checkUrl, portAllowed, resolveSafe, systemResolver } from "./safety";
import type { Resolved, Resolver } from "./safety";

export const USER_AGENT = "SessionDoctorSiteScan/0.1";

export const LIMITS = { maxPages: 11, maxBytes: 1024 * 1024, requestMs: 8000, totalMs: 20000, maxRedirects: 3, robotsBytes: 256 * 1024 } as const;

// resolve and tlsCa exist for tests (a fake name server answer, a local test certificate). The HTTP route never sets any option.
export type ScanOptions = { allowLoopback?: boolean; maxPages?: number; maxBytes?: number; requestMs?: number; totalMs?: number; resolve?: Resolver; tlsCa?: string };

export type ScanHeaders = { server?: string; lastModified?: string; https: boolean };

export type ScanResult = { ok: true; pages: PageFacts[]; truncated: string[]; headers: ScanHeaders } | { ok: false; error: string };

// DNS rebinding is closed: every hop resolves the name once, checks every address, and connects to the first
// checked address (node:http and node:https with a lookup that returns only that address). The Host header and the TLS
// server name stay the original name, so certificates are still checked against it.

class ScanError extends Error {}

const MESSAGES = {
	// One message for a name that does not exist and a name that points somewhere private: the answer must not reveal which.
	blocked: NOT_SCANNABLE,
	unreachable: "Could not reach that site.",
	notFound: NOT_SCANNABLE,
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

export type Budget = { allowLoopback: boolean; maxBytes: number; requestMs: number; total: AbortSignal; resolve: Resolver; tlsCa?: string; agent?: string };

export type Fetched = { url: URL; status: number; contentType: string; headers: Headers; text: string; truncated: boolean };

const toHeaders = (res: IncomingMessage): Headers => {
	const h = new Headers();
	for (const [k, v] of Object.entries(res.headers)) {
		if (v === undefined) continue;
		try {
			h.set(k, Array.isArray(v) ? v.join(", ") : v);
		} catch {
			// a header value fetch rules refuse is dropped
		}
	}
	return h;
};

// Connects to the already-checked address. The name stays in the Host header and in the TLS server name.
const connect = (url: URL, pinned: Resolved, b: Budget, signal: AbortSignal): Promise<IncomingMessage> =>
	new Promise((resolve, reject) => {
		const secure = url.protocol === "https:";
		const lookup: LookupFunction = (_host, options, cb) => {
			const done = cb as (...args: unknown[]) => void;
			if (options?.all) done(null, [{ address: pinned.address, family: pinned.family }]);
			else done(null, pinned.address, pinned.family);
		};
		const req = (secure ? httpsRequest : httpRequest)(
			{
				hostname: url.hostname.replace(/^\[|\]$/g, ""),
				port: url.port === "" ? (secure ? 443 : 80) : Number(url.port),
				path: url.pathname + url.search,
				method: "GET",
				agent: false,
				headers: { "user-agent": b.agent ?? USER_AGENT, accept: "text/html,application/xhtml+xml,text/plain;q=0.8", "accept-encoding": "gzip, deflate, br" },
				lookup,
				...(secure && b.tlsCa ? { ca: b.tlsCa } : {}),
			},
			resolve,
		);
		// The error listener comes first: destroying a request that has none raises an unhandled error.
		req.on("error", reject);
		const abort = () => req.destroy(new Error("aborted"));
		req.on("close", () => signal.removeEventListener("abort", abort));
		if (signal.aborted) return abort();
		signal.addEventListener("abort", abort, { once: true });
		req.end();
	});

// Rejects when the signal aborts, whatever the promise is doing (a name lookup has no timer of its own).
const raceAbort = <T>(p: Promise<T>, signal: AbortSignal): Promise<T> =>
	new Promise<T>((resolve, reject) => {
		const abort = () => reject(new ScanError(MESSAGES.timeout));
		if (signal.aborted) return abort();
		signal.addEventListener("abort", abort, { once: true });
		p.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
	});

const DECODERS: Record<string, () => NodeJS.ReadWriteStream> = { gzip: createGunzip, "x-gzip": createGunzip, deflate: createInflate, br: createBrotliDecompress };

// Reads at most max bytes of the decoded body, then destroys the connection.
const readCapped = async (res: IncomingMessage, max: number, signal: AbortSignal): Promise<{ text: string; truncated: boolean }> => {
	const encoding = String(res.headers["content-encoding"] ?? "").trim().toLowerCase();
	const make = DECODERS[encoding];
	if (encoding !== "" && encoding !== "identity" && !make) throw new ScanError(MESSAGES.notHtml);
	// pipeline passes errors and early closes from the response on to the decoder and destroys both when either ends.
	const source: Readable = make ? (pipeline(res, make(), () => undefined) as unknown as Readable) : res;
	const stop = () => source.destroy(new Error("aborted"));
	if (signal.aborted) stop();
	signal.addEventListener("abort", stop, { once: true });
	const chunks: Buffer[] = [];
	let total = 0;
	let truncated = false;
	try {
		for await (const chunk of source as AsyncIterable<Buffer>) {
			const room = max - total;
			if (chunk.length >= room) {
				chunks.push(chunk.subarray(0, room));
				total += room;
				truncated = true;
				break;
			}
			chunks.push(chunk);
			total += chunk.length;
		}
	} finally {
		signal.removeEventListener("abort", stop);
		source.destroy();
		res.destroy();
	}
	return { text: decodeBody(String(res.headers["content-type"] ?? ""), Buffer.concat(chunks)), truncated };
};

// Every hop: URL rules, one name lookup, every address checked, connect to the checked address. Redirects are followed by hand.
export const fetchChecked = (start: string, b: Budget, wantBody: (contentType: string) => boolean, maxBytes: number): Promise<Fetched> => raceAbort(fetchHops(start, b, wantBody, maxBytes), b.total);

const fetchHops = async (start: string, b: Budget, wantBody: (contentType: string) => boolean, maxBytes: number): Promise<Fetched> => {
	let next = start;
	for (let hop = 0; hop <= LIMITS.maxRedirects; hop++) {
		const checked = checkUrl(next, b.allowLoopback, true);
		if (!checked.ok) throw new ScanError(hop === 0 ? checked.reason : MESSAGES.blocked);
		const url = checked.url;
		const signal = AbortSignal.any([b.total, AbortSignal.timeout(b.requestMs)]);
		try {
			const pinned = await raceAbort(resolveSafe(url.hostname, b.allowLoopback, b.resolve).catch(() => Promise.reject(new ScanError(NOT_SCANNABLE))), signal);
			if (!portAllowed(url, pinned.address, b.allowLoopback)) throw new ScanError(hop === 0 ? "Only the standard web ports 80 and 443 can be scanned." : MESSAGES.blocked);
			const res = await connect(url, pinned, b, signal);
			const status = res.statusCode ?? 0;
			const headers = toHeaders(res);
			const location = headers.get("location");
			if (REDIRECTS.has(status) && location) {
				res.destroy();
				try {
					next = new URL(location, url).href;
				} catch {
					throw new ScanError(MESSAGES.unreachable);
				}
				continue;
			}
			const contentType = (headers.get("content-type") ?? "").toLowerCase();
			if (status >= 400 || !wantBody(contentType)) {
				res.destroy();
				return { url, status, contentType, headers, text: "", truncated: false };
			}
			return { url, status, contentType, headers, ...(await readCapped(res, maxBytes, signal)) };
		} catch (e) {
			if (signal.aborted) throw new ScanError(MESSAGES.timeout);
			throw e;
		}
	}
	throw new ScanError(MESSAGES.redirects);
};

export const isHtml = (contentType: string): boolean => /^(text\/html|application\/xhtml\+xml)\b/.test(contentType);

export const explain = (e: unknown): string => {
	if (e instanceof ScanError) return e.message;
	if (e instanceof BlockedAddressError) return MESSAGES.blocked;
	const code = (e as { code?: string })?.code;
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

// One budget per run: the total time starts when it is made.
export const budgetOf = (opts: ScanOptions = {}): Budget => ({
	allowLoopback: opts.allowLoopback ?? process.env.SCAN_ALLOW_LOOPBACK === "1",
	maxBytes: opts.maxBytes ?? LIMITS.maxBytes,
	requestMs: opts.requestMs ?? LIMITS.requestMs,
	total: AbortSignal.timeout(opts.totalMs ?? LIMITS.totalMs),
	resolve: opts.resolve ?? systemResolver,
	tlsCa: opts.tlsCa,
});

export const scanSite = async (raw: string, opts: ScanOptions = {}): Promise<ScanResult> => {
	const maxPages = Math.max(1, Math.floor(opts.maxPages ?? LIMITS.maxPages));
	const b = budgetOf(opts);
	try {
		const first = checkUrl(raw, b.allowLoopback, true);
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
