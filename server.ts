import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join, normalize, resolve, sep } from "node:path";
import { CONSENT_VERSION } from "./src/copy";
import { isEventType, isValidEmail } from "./src/logic/events";
import { clientKey, createRateLimiter } from "./src/logic/ratelimit";
import { DEFAULT_PACK_ID, isPackId } from "./src/packs";
import { cleanOwnerName, cleanProfile, cleanRules, clampAt, isSession, rememberBounded } from "./src/logic/validate";
import { handOff, type HandoffConfig, readServiceKey, type SubmissionRow } from "./src/onboard";
import { scanSite } from "./src/scan";
import type { ScanOptions } from "./src/scan";
import type { Mailer } from "./src/mail";
import { runAudit } from "./src/shaman/fetch";
import { firstResult } from "./src/shaman/first";
import { createFunnel } from "./src/shaman/funnel";
import { DAY_MS, HOUR_MS, cacheMsFrom } from "./src/shaman/limits";
import { createAuditService } from "./src/shaman/service";
import type { Guard } from "./src/shaman/service";
import { normalizeSite } from "./src/shaman/site";
import type { Site } from "./src/shaman/site";

export const MAX_BODY_BYTES = 20 * 1024;
export const SCAN_LIMIT = 10;
export const SCAN_WINDOW_MS = 60 * 1000;
export const SCAN_CONCURRENCY = 4;
export const SCAN_GLOBAL_PER_MINUTE = 60;
const MAX_URL_LENGTH = 2048;
export const AUDIT_PURGE_MS = DAY_MS;
export const FOLLOW_UP_CHECK_MS = HOUR_MS;
// An answer about a report email never comes sooner than this, so its speed does not tell whether a mail was held back.
export const FULL_ANSWER_MS = 1500;

// mailer null: mail is off and the page says that the email could not be sent.
export type MailOptions = { mailer: Mailer | null; stopFile: string | undefined; dailyMax?: number; checkMs?: number; answerMs?: number };

export type ServerOptions = { port: number; dataDir: string; handoff?: HandoffConfig; staticDir?: string; hostname?: string; bodyDeadlineMs?: number; maxFileBytes?: number; now?: () => number; auditCacheMs?: number; auditPurgeMs?: number; auditScan?: ScanOptions; mail?: MailOptions };

export const EVENT_LIMIT = 120;
export const SUBMIT_LIMIT = 10;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_SEEN = 10000;

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
	"content-security-policy": "default-src 'self'; frame-ancestors 'none'",
	"x-content-type-options": "nosniff",
	"referrer-policy": "no-referrer",
};

export const BODY_DEADLINE_MS = 5000;
export const MAX_BODY_READS = 16;
// Seconds of silence on a connection before Bun closes it. A scan answers within 20 s, so this stays above that.
export const IDLE_TIMEOUT_S = 30;

class HttpError extends Error {
	constructor(readonly status: number, message: string) {
		super(message);
	}
}

const packOf = (v: unknown): string => {
	if (v === undefined) return DEFAULT_PACK_ID;
	if (!isPackId(v)) throw new HttpError(400, "unknown pack");
	return v;
};

const json = (status: number, body: unknown): Response => Response.json(body, { status });

const LOCAL_NAMES = ["localhost", "127.0.0.1", "[::1]"];

const extraHosts = (v: string | undefined): string[] =>
	(v ?? "")
		.split(",")
		.map((h) => h.trim().toLowerCase())
		.filter((h) => h !== "");

// Every request: the Host header must be on the list; an Origin, when present, must parse, must not be "null", and must be on the list.
// With a scheme given (ORIGIN_SCHEME, for example https behind a TLS proxy), the Origin must use that scheme as well.
export const refuseUnlessLocal = (req: Request, allowed: ReadonlySet<string>, scheme?: string): void => {
	if (!allowed.has((req.headers.get("host") ?? "").toLowerCase())) throw new HttpError(403, "host not allowed");
	const origin = req.headers.get("origin");
	if (origin === null) return;
	let host: string;
	let protocol: string;
	try {
		const parsed = new URL(origin);
		host = parsed.host.toLowerCase();
		protocol = parsed.protocol;
	} catch {
		throw new HttpError(403, "origin not allowed");
	}
	if (origin === "null" || !allowed.has(host)) throw new HttpError(403, "origin not allowed");
	if (scheme !== undefined && protocol !== `${scheme}:`) throw new HttpError(403, "origin not allowed");
};

// The socket address, unless the server is explicitly run behind a proxy (TRUST_PROXY=1): then the last
// X-Forwarded-For entry, which is the one the proxy itself added. Always grouped (IPv6 by /64).
const clientOf = (req: Request, socketAddress: string | undefined): string => {
	const forwarded = process.env.TRUST_PROXY === "1" ? (req.headers.get("x-forwarded-for") ?? "").split(",").pop()?.trim() : undefined;
	return clientKey(forwarded || socketAddress || "unknown");
};

const isWebUrl = (v: unknown): v is string => {
	if (typeof v !== "string" || v.trim() === "" || v.length > MAX_URL_LENGTH) return false;
	try {
		const p = new URL(v.trim()).protocol;
		return p === "http:" || p === "https:";
	} catch {
		return false;
	}
};

const readLimited = async (req: Request, max: number, signal?: AbortSignal): Promise<string> => {
	const declared = Number(req.headers.get("content-length") ?? "0");
	if (declared > max) throw new HttpError(413, "body too large");
	const chunks: Uint8Array[] = [];
	let total = 0;
	const reader = req.body?.getReader();
	signal?.addEventListener("abort", () => void reader?.cancel().catch(() => undefined), { once: true });
	while (reader) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (total > max) {
			await reader.cancel();
			throw new HttpError(413, "body too large");
		}
		chunks.push(value);
	}
	return Buffer.concat(chunks).toString("utf8");
};

// The whole body must arrive within deadlineMs (408 otherwise, connection closed); the reader is cancelled so nothing stays held.
const readJson = async (req: Request, deadlineMs: number): Promise<Record<string, unknown>> => {
	const ctl = new AbortController();
	const timer = setTimeout(() => ctl.abort(), deadlineMs);
	let raw: string;
	try {
		raw = await Promise.race([readLimited(req, MAX_BODY_BYTES, ctl.signal), new Promise<never>((_, reject) => ctl.signal.addEventListener("abort", () => reject(new HttpError(408, "request body too slow")), { once: true }))]);
	} finally {
		clearTimeout(timer);
	}
	try {
		const v = JSON.parse(raw);
		if (v === null || typeof v !== "object" || Array.isArray(v)) throw new Error("not an object");
		return v as Record<string, unknown>;
	} catch {
		throw new HttpError(400, "invalid JSON");
	}
};

// Every response, whatever made it, carries the same headers.
const secure = (res: Response): Response => {
	const headers = new Headers(res.headers);
	for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
	return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
};

// A tiny icon so the browser's automatic request does not fail. Plain SVG, served for /favicon.ico.
export const FAVICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="3" fill="#b4451f"/><path d="M4 8.5l3 3 5-6" fill="none" stroke="#fff" stroke-width="2"/></svg>';

const requireJson = (req: Request): void => {
	if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) throw new HttpError(415, "content type must be application/json");
};

const staticFile = (staticDir: string | undefined, pathname: string): Response => {
	if (!staticDir) return json(404, { error: "not found" });
	const root = resolve(staticDir);
	let rel: string;
	try {
		rel = decodeURIComponent(pathname);
	} catch {
		return json(404, { error: "not found" });
	}
	const target = resolve(root, "." + normalize(rel === "/" ? "/index.html" : rel));
	if (target !== root && !target.startsWith(root + sep)) return json(404, { error: "not found" });
	if (rel.includes(":")) return json(404, { error: "not found" }); // Windows stream names such as index.html::$DATA
	// Only regular, non-empty files: a directory would fail while streaming, after any error handling has returned.
	const info = statSync(target, { throwIfNoEntry: false });
	return info?.isFile() && info.size > 0 ? new Response(Bun.file(target)) : json(404, { error: "not found" });
};

export const startServer = (opts: ServerOptions): { stop(): void; port: number; idle(): Promise<void> } => {
	const deadlineMs = opts.bodyDeadlineMs ?? BODY_DEADLINE_MS;
	let bodyReads = 0;
	mkdirSync(opts.dataDir, { recursive: true });
	const maxFileBytes = opts.maxFileBytes ?? MAX_FILE_BYTES;
	const append = (name: string, row: unknown) => {
		const file = join(opts.dataDir, name);
		if (existsSync(file) && statSync(file).size >= maxFileBytes) throw new HttpError(507, "storage for this data file is full; the operator must archive it");
		appendFileSync(file, JSON.stringify(row) + "\n");
	};
	// Duplicate check for submissions: bounded in memory, rebuilt from the file at start so a restart does not forget.
	const seen = new Set<string>();
	// Hand a stored row to the control plane after the answer is built. Off unless configured; a missing key file turns it off with one log line.
	const serviceKey = opts.handoff ? readServiceKey(opts.handoff.keyFile) : null;
	if (opts.handoff && serviceKey === null) console.error("sessiondoctor intake: service key file unreadable; onboarding is off");
	const pending = new Set<Promise<unknown>>();
	const handOffLater = (row: SubmissionRow) => {
		if (!opts.handoff || serviceKey === null) return;
		const p: Promise<unknown> = handOff({ apiUrl: opts.handoff.apiUrl, serviceKey }, opts.dataDir, row)
			.catch(() => console.error("sessiondoctor intake: onboard failed"))
			.finally(() => pending.delete(p));
		pending.add(p);
	};
	const submissionsFile = join(opts.dataDir, "submissions.jsonl");
	if (existsSync(submissionsFile)) {
		for (const line of readFileSync(submissionsFile, "utf8").split("\n")) {
			try {
				const row = JSON.parse(line);
				if (typeof row.email === "string") rememberBounded(seen, `${row.session ?? ""}|${row.email}`, MAX_SEEN);
			} catch {
				// a damaged line is skipped
			}
		}
	}
	const clock = opts.now ?? Date.now;
	// Read at each use, like a scan: SCAN_ALLOW_LOOPBACK is for local tests and is absent in production.
	const loopbackAllowed = (): boolean => opts.auditScan?.allowLoopback ?? process.env.SCAN_ALLOW_LOOPBACK === "1";
	const auditService = createAuditService({
		dataDir: opts.dataDir,
		now: clock,
		cacheMs: opts.auditCacheMs ?? cacheMsFrom(process.env.AUDIT_CACHE_SECONDS),
		append,
		run: (site, takenAt) => runAudit(site, takenAt, { ...opts.auditScan, allowLoopback: loopbackAllowed() }),
	});
	const funnel = createFunnel({ dataDir: opts.dataDir, now: clock, append, mailer: opts.mail?.mailer ?? null, stopFile: opts.mail?.stopFile, dailyMax: opts.mail?.dailyMax });
	// Retention: old reports, requests and mail records go at start and once a day.
	const purge = () => {
		auditService.purge();
		funnel.purge();
	};
	purge();
	const purgeTimer = setInterval(purge, opts.auditPurgeMs ?? AUDIT_PURGE_MS);
	purgeTimer.unref();
	const followUp = () => void funnel.followUp().catch(() => console.error("sessiondoctor intake: follow-up failed"));
	followUp();
	const followUpTimer = setInterval(followUp, opts.mail?.checkMs ?? FOLLOW_UP_CHECK_MS);
	followUpTimer.unref();
	const eventLimiter = createRateLimiter(EVENT_LIMIT, SCAN_WINDOW_MS);
	const submitLimiter = createRateLimiter(SUBMIT_LIMIT, SCAN_WINDOW_MS);
	const tooMany = () => Response.json({ error: "too many requests, try again in a minute" }, { status: 429, headers: { "retry-after": "60" } });
	const scanLimiter = createRateLimiter(SCAN_LIMIT, SCAN_WINDOW_MS);
	const globalLimiter = createRateLimiter(SCAN_GLOBAL_PER_MINUTE, SCAN_WINDOW_MS, 1);
	const auditLimiter = createRateLimiter(SCAN_LIMIT, SCAN_WINDOW_MS);
	let scansRunning = 0;
	// Host values this server answers to. Filled once the port is known. The Host header of a request is never trusted
	// on its own: a rebinding page controls it, so it must match this fixed list.
	const allowedHosts = new Set<string>(extraHosts(process.env.ALLOWED_HOSTS));
	const originScheme = process.env.ORIGIN_SCHEME === "http" || process.env.ORIGIN_SCHEME === "https" ? process.env.ORIGIN_SCHEME : undefined;

	const onEvent = async (req: Request, client: string): Promise<Response> => {
		if (!eventLimiter.allow(client, Date.now())) return tooMany();
		requireJson(req);
		const b = await readJson(req, deadlineMs);
		if (!isEventType(b.type) || !isSession(b.session)) throw new HttpError(400, "invalid event");
		append("events.jsonl", { type: b.type, at: clampAt(b.at, Date.now()), session: b.session, pack: packOf(b.pack) });
		return new Response(null, { status: 204 });
	};

	const onSubmit = async (req: Request, client: string): Promise<Response> => {
		if (!submitLimiter.allow(client, Date.now())) return tooMany();
		requireJson(req);
		const b = await readJson(req, deadlineMs);
		if (b.consent !== true) throw new HttpError(400, "consent is required");
		if (b.consentVersion !== CONSENT_VERSION) throw new HttpError(400, "the consent wording has changed; reload the page and agree again");
		if (!isValidEmail(b.email)) throw new HttpError(400, "a valid email is required");
		const email = b.email.trim().toLowerCase();
		if (b.session !== undefined && !isSession(b.session)) throw new HttpError(400, "invalid session");
		const session = b.session ?? "";
		const ownerName = b.ownerName === undefined ? undefined : cleanOwnerName(b.ownerName);
		if (ownerName === null) throw new HttpError(400, "invalid owner name");
		const pack = packOf(b.pack);
		const profile = b.profile === undefined || b.profile === null ? null : cleanProfile(b.profile);
		const rules = b.rules === undefined || b.rules === null ? null : cleanRules(b.rules);
		if ((b.profile !== undefined && b.profile !== null && profile === null) || (b.rules !== undefined && b.rules !== null && rules === null)) throw new HttpError(400, "invalid profile or rules");
		const key = `${session}|${email}`;
		if (seen.has(key)) return json(200, { ok: true, duplicate: true });
		const stored = { email, ...(ownerName === undefined ? {} : { ownerName }), consent: true, consentVersion: CONSENT_VERSION, session, pack, at: Date.now(), profile, rules };
		append("submissions.jsonl", stored);
		handOffLater(stored);
		rememberBounded(seen, key, MAX_SEEN);
		return json(200, { ok: true });
	};

	// Only the url is read from the body. Loopback is never settable here (SCAN_ALLOW_LOOPBACK is read from the environment inside scanSite).
	const onScan = async (req: Request, client: string): Promise<Response> => {
		if (!scanLimiter.allow(client, Date.now())) return Response.json({ error: "too many scans, try again in a minute" }, { status: 429, headers: { "retry-after": "60" } });
		const busy = () => Response.json({ error: "the scanner is busy, try again shortly" }, { status: 503, headers: { "retry-after": "10" } });
		if (!globalLimiter.allow("all", Date.now())) return busy();
		requireJson(req);
		// 1. Read and check the body first, under a deadline. A client that stalls here holds a small body-read slot for at most
		//    deadlineMs and never a scan slot.
		if (bodyReads >= MAX_BODY_READS) return busy();
		bodyReads++;
		let url: string;
		try {
			const b = await readJson(req, deadlineMs);
			if (!isWebUrl(b.url)) throw new HttpError(400, "a web address (http or https) is required");
			url = b.url;
		} finally {
			bodyReads--;
		}
		// 2. The scan slot is checked and taken with nothing awaited in between, then given back on every exit.
		if (scansRunning >= SCAN_CONCURRENCY) return busy();
		scansRunning++;
		try {
			return json(200, await scanSite(url));
		} finally {
			scansRunning--;
		}
	};

	// Same slot rules as a scan: the cap is checked and taken with nothing awaited in between, and given back on every exit.
	const guard: Guard = async (work) => {
		if (!globalLimiter.allow("all", Date.now())) return "busy";
		if (scansRunning >= SCAN_CONCURRENCY) return "busy";
		scansRunning++;
		try {
			return await work();
		} finally {
			scansRunning--;
		}
	};

	// Emails the full report. The answer says only whether mail works, never what is known about the address.
	const onFull = async (email: string, site: Site, busy: () => Response): Promise<Response> => {
		const started = Date.now();
		const out = await auditService.full(site, guard);
		if (out.kind === "busy") return busy();
		if (out.kind === "error") return json(422, { error: out.error });
		auditService.record(email, site.site);
		const sent = await funnel.sendReport(email, out.report);
		await Bun.sleep(Math.max(0, (opts.mail?.answerMs ?? FULL_ANSWER_MS) - (Date.now() - started)));
		return json(200, { sent });
	};

	// Body: url (a site name or address; only the host is used). With want "full" also email: the full report goes there and
	// is never in the answer. Loopback is never settable here.
	const onAudit = async (req: Request, client: string): Promise<Response> => {
		if (!auditLimiter.allow(client, Date.now())) return Response.json({ error: "too many audits, try again in a minute" }, { status: 429, headers: { "retry-after": "60" } });
		const busy = () => Response.json({ error: "the scanner is busy, try again shortly" }, { status: 503, headers: { "retry-after": "10" } });
		requireJson(req);
		if (bodyReads >= MAX_BODY_READS) return busy();
		bodyReads++;
		let b: Record<string, unknown>;
		try {
			b = await readJson(req, deadlineMs);
		} finally {
			bodyReads--;
		}
		if (b.want !== undefined && b.want !== "full") throw new HttpError(400, "unknown request");
		const site = normalizeSite(b.url, loopbackAllowed());
		if (!site.ok) throw new HttpError(400, site.reason);
		if (b.want === "full") {
			if (!isValidEmail(b.email)) throw new HttpError(400, "a valid email is required");
			return await onFull(b.email.trim().toLowerCase(), site, busy);
		}
		const out = await auditService.request(site, guard);
		switch (out.kind) {
			case "busy":
				return busy();
			case "error":
				return json(422, { error: out.error });
			case "limited":
				auditService.recordLimitHit(site.site, out.limit);
				return Response.json({ error: out.message, nextAllowedAt: out.nextAllowedAt, site: site.site, checks: auditService.checks(site.site) }, { status: 429, headers: { "retry-after": String(Math.max(1, Math.ceil((Date.parse(out.nextAllowedAt) - clock()) / 1000))) } });
			case "report": {
				const { kind: _kind, report, ...rest } = out;
				return json(200, { ...firstResult(report), checks: auditService.checks(site.site), ...rest });
			}
		}
	};

	const answer = async (req: Request, srv: { requestIP: (r: Request) => { address: string } | null }): Promise<Response> => {
		try {
			refuseUnlessLocal(req, allowedHosts, originScheme);
			const { pathname } = new URL(req.url);
			const post = req.method === "POST";
			if (pathname === "/event" || pathname === "/submit" || pathname === "/scan" || pathname === "/audit") {
				if (!post) return json(405, { error: "method not allowed" });
				const client = clientOf(req, srv.requestIP(req)?.address);
				if (pathname === "/scan") return await onScan(req, client);
				if (pathname === "/audit") return await onAudit(req, client);
				return pathname === "/event" ? await onEvent(req, client) : await onSubmit(req, client);
			}
			if (req.method !== "GET" && req.method !== "HEAD") return json(405, { error: "method not allowed" });
			if (pathname === "/favicon.ico") return new Response(FAVICON_SVG, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } });
			return staticFile(opts.staticDir, pathname);
		} catch (e) {
			if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status, ...(e.status === 408 ? { headers: { connection: "close" } } : {}) });
			return json(500, { error: "server error" });
		}
	};

	const server = Bun.serve({
		port: opts.port,
		hostname: opts.hostname ?? "127.0.0.1",
		idleTimeout: IDLE_TIMEOUT_S,
		development: false,
		// Bun's own error page names the working directory; this answer does not.
		error: () => secure(Response.json({ error: "server error" }, { status: 500 })),
		async fetch(req, srv) {
			return secure(await answer(req, srv));
		},
	});

	for (const h of LOCAL_NAMES) allowedHosts.add(`${h}:${server.port}`);
	if (server.port === 80) for (const h of LOCAL_NAMES) allowedHosts.add(h);
	const idle = async () => {
		while (pending.size > 0) await Promise.allSettled([...pending]);
	};
	return { stop: () => (clearInterval(purgeTimer), clearInterval(followUpTimer), void server.stop(true)), port: server.port as number, idle };
};
