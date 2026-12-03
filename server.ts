import { appendFileSync, mkdirSync } from "node:fs";
import { join, normalize, resolve, sep } from "node:path";
import { isEventType, isValidEmail } from "./src/logic/events";
import { clientKey, createRateLimiter } from "./src/logic/ratelimit";
import { DEFAULT_PACK_ID, isPackId } from "./src/packs";
import { scanSite } from "./src/scan";

export const MAX_BODY_BYTES = 20 * 1024;
export const SCAN_LIMIT = 10;
export const SCAN_WINDOW_MS = 60 * 1000;
export const SCAN_CONCURRENCY = 4;
export const SCAN_GLOBAL_PER_MINUTE = 60;
const MAX_URL_LENGTH = 2048;

export type ServerOptions = { port: number; dataDir: string; staticDir?: string; hostname?: string; bodyDeadlineMs?: number };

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
export const refuseUnlessLocal = (req: Request, allowed: ReadonlySet<string>): void => {
	if (!allowed.has((req.headers.get("host") ?? "").toLowerCase())) throw new HttpError(403, "host not allowed");
	const origin = req.headers.get("origin");
	if (origin === null) return;
	let host: string;
	try {
		host = new URL(origin).host.toLowerCase();
	} catch {
		throw new HttpError(403, "origin not allowed");
	}
	if (origin === "null" || !allowed.has(host)) throw new HttpError(403, "origin not allowed");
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
	const file = Bun.file(target);
	return file.size > 0 ? new Response(file) : json(404, { error: "not found" });
};

export const startServer = (opts: ServerOptions): { stop(): void; port: number } => {
	const deadlineMs = opts.bodyDeadlineMs ?? BODY_DEADLINE_MS;
	let bodyReads = 0;
	mkdirSync(opts.dataDir, { recursive: true });
	const append = (name: string, row: unknown) => appendFileSync(join(opts.dataDir, name), JSON.stringify(row) + "\n");
	const seen = new Set<string>();
	const scanLimiter = createRateLimiter(SCAN_LIMIT, SCAN_WINDOW_MS);
	const globalLimiter = createRateLimiter(SCAN_GLOBAL_PER_MINUTE, SCAN_WINDOW_MS, 1);
	let scansRunning = 0;
	// Host values this server answers to. Filled once the port is known. The Host header of a request is never trusted
	// on its own: a rebinding page controls it, so it must match this fixed list.
	const allowedHosts = new Set<string>(extraHosts(process.env.ALLOWED_HOSTS));

	const onEvent = async (req: Request): Promise<Response> => {
		const b = await readJson(req, deadlineMs);
		if (!isEventType(b.type) || typeof b.session !== "string" || b.session.length === 0 || b.session.length > 100) throw new HttpError(400, "invalid event");
		append("events.jsonl", { type: b.type, at: typeof b.at === "number" ? b.at : Date.now(), session: b.session, pack: packOf(b.pack) });
		return new Response(null, { status: 204 });
	};

	const onSubmit = async (req: Request): Promise<Response> => {
		const b = await readJson(req, deadlineMs);
		if (b.consent !== true) throw new HttpError(400, "consent is required");
		if (!isValidEmail(b.email)) throw new HttpError(400, "a valid email is required");
		const email = b.email.trim().toLowerCase();
		const session = typeof b.session === "string" ? b.session.slice(0, 100) : "";
		const pack = packOf(b.pack);
		const key = `${session}|${email}`;
		if (seen.has(key)) return json(200, { ok: true, duplicate: true });
		seen.add(key);
		append("submissions.jsonl", { email, consent: true, session, pack, at: Date.now(), profile: b.profile ?? null, rules: b.rules ?? null });
		return json(200, { ok: true });
	};

	// Only the url is read from the body. Loopback is never settable here (SCAN_ALLOW_LOOPBACK is read from the environment inside scanSite).
	const onScan = async (req: Request, client: string): Promise<Response> => {
		if (!scanLimiter.allow(client, Date.now())) return Response.json({ error: "too many scans, try again in a minute" }, { status: 429, headers: { "retry-after": "60" } });
		const busy = () => Response.json({ error: "the scanner is busy, try again shortly" }, { status: 503, headers: { "retry-after": "10" } });
		if (!globalLimiter.allow("all", Date.now())) return busy();
		if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) throw new HttpError(415, "content type must be application/json");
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

	const server = Bun.serve({
		port: opts.port,
		hostname: opts.hostname ?? "127.0.0.1",
		idleTimeout: IDLE_TIMEOUT_S,
		async fetch(req, srv) {
			try {
				refuseUnlessLocal(req, allowedHosts);
				const { pathname } = new URL(req.url);
				const post = req.method === "POST";
				if (pathname === "/event" || pathname === "/submit" || pathname === "/scan") {
					if (!post) return json(405, { error: "method not allowed" });
					if (pathname === "/scan") return await onScan(req, clientOf(req, srv.requestIP(req)?.address));
					return pathname === "/event" ? await onEvent(req) : await onSubmit(req);
				}
				if (req.method !== "GET" && req.method !== "HEAD") return json(405, { error: "method not allowed" });
				return staticFile(opts.staticDir, pathname);
			} catch (e) {
				if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status, ...(e.status === 408 ? { headers: { connection: "close" } } : {}) });
				return json(500, { error: "server error" });
			}
		},
	});

	for (const h of LOCAL_NAMES) allowedHosts.add(`${h}:${server.port}`);
	if (server.port === 80) for (const h of LOCAL_NAMES) allowedHosts.add(h);
	return { stop: () => void server.stop(true), port: server.port as number };
};
