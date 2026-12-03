import { lookup } from "node:dns/promises";

// Shown for a private address and for a name that does not resolve alike.
export const NOT_SCANNABLE = "That address could not be scanned. Check the spelling; it may not be a public website.";

export class BlockedAddressError extends Error {}

export type UrlCheck = { ok: true; url: URL } | { ok: false; reason: string };

const MAX_URL_LENGTH = 2048;
const ALLOWED_PORTS = new Set(["", "80", "443"]);

const parseV4 = (s: string): number[] | null => {
	const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
	if (!m) return null;
	const parts = m.slice(1).map((p) => (p.length > 1 && p.startsWith("0") ? Number.NaN : Number(p)));
	return parts.every((n) => n >= 0 && n <= 255) ? parts : null;
};

export const parseV6 = (input: string): number[] | null => {
	const s = input.split("%")[0];
	if (!/^[0-9a-fA-F:.]+$/.test(s) || !s.includes(":")) return null;
	const halves = s.split("::");
	if (halves.length > 2) return null;
	const groups = (part: string): number[] | null => {
		if (part === "") return [];
		const out: number[] = [];
		const pieces = part.split(":");
		for (let i = 0; i < pieces.length; i++) {
			const p = pieces[i];
			if (p.includes(".")) {
				const v4 = i === pieces.length - 1 ? parseV4(p) : null;
				if (!v4) return null;
				out.push(v4[0] * 256 + v4[1], v4[2] * 256 + v4[3]);
			} else if (/^[0-9a-fA-F]{1,4}$/.test(p)) out.push(parseInt(p, 16));
			else return null;
		}
		return out;
	};
	const head = groups(halves[0]);
	const tail = halves.length === 2 ? groups(halves[1]) : [];
	if (!head || !tail) return null;
	if (halves.length === 1) return head.length === 8 ? head : null;
	const fill = 8 - head.length - tail.length;
	return fill >= 1 ? [...head, ...Array<number>(fill).fill(0), ...tail] : null;
};

const blockedV4 = ([a, b, c, d]: number[]): boolean =>
	a === 0 ||
	a === 10 ||
	a === 127 ||
	a >= 224 ||
	(a === 100 && b >= 64 && b <= 127) ||
	(a === 169 && b === 254) ||
	(a === 172 && b >= 16 && b <= 31) ||
	(a === 192 && b === 168) ||
	(a === 192 && b === 0 && c === 0) ||
	(a === 198 && (b === 18 || b === 19)) ||
	(a === 192 && b === 0 && c === 2) || // documentation ranges
	(a === 198 && b === 51 && c === 100) ||
	(a === 203 && b === 0 && c === 113) ||
	(a === 168 && b === 63 && c === 129 && d === 16); // Azure WireServer

const v4Of = (hi: number, lo: number): number[] => [hi >> 8, hi & 255, lo >> 8, lo & 255];

export const isBlockedAddress = (ip: string): boolean => {
	const v4 = parseV4(ip);
	if (v4) return blockedV4(v4);
	const g = parseV6(ip);
	if (!g) return true;
	const first5Zero = g.slice(0, 5).every((x) => x === 0);
	if (first5Zero && g[5] === 0xffff) return blockedV4(v4Of(g[6], g[7]));
	if (first5Zero) return true; // ::, ::1, and the other ::/80 forms
	if (g.slice(0, 4).every((x) => x === 0) && g[4] === 0xffff && g[5] === 0) return blockedV4(v4Of(g[6], g[7])); // SIIT ::ffff:0:a.b.c.d
	if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1) return true; // local-use NAT64 64:ff9b:1::/48
	if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return blockedV4(v4Of(g[6], g[7])); // NAT64
	if (g[0] === 0x2001 && g[1] === 0) return true; // Teredo 2001::/32
	if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // documentation 2001:db8::/32
	if (g[0] === 0x2002) return blockedV4(v4Of(g[1], g[2])); // 6to4
	return (g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0 || (g[0] & 0xff00) === 0xff00;
};

const isLoopback = (ip: string): boolean => {
	const v4 = parseV4(ip);
	if (v4) return v4[0] === 127;
	const g = parseV6(ip);
	return g !== null && g.slice(0, 7).every((x) => x === 0) && g[7] === 1;
};

const bareHost = (hostname: string): string => hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();

const isLocalName = (host: string): boolean => host === "localhost" || host.endsWith(".localhost");

const isLiteral = (host: string): boolean => parseV4(host) !== null || host.includes(":");

// anyPort leaves the port rule to the caller, who applies portAllowed once the address is known.
export const checkUrl = (raw: string, allowLoopback = false, anyPort = false): UrlCheck => {
	if (typeof raw !== "string" || raw.trim() === "" || raw.length > MAX_URL_LENGTH) return { ok: false, reason: "That does not look like a web address." };
	let url: URL;
	try {
		url = new URL(raw.trim());
	} catch {
		return { ok: false, reason: "That does not look like a web address." };
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false, reason: "Only http and https addresses can be scanned." };
	if (url.username !== "" || url.password !== "") return { ok: false, reason: "Addresses with a user name or password are not allowed." };
	const host = bareHost(url.hostname);
	if (host === "") return { ok: false, reason: "The address has no host name." };
	const literal = isLiteral(host);
	const loopback = literal ? isLoopback(host) : isLocalName(host);
	if (literal && isBlockedAddress(host) && !(allowLoopback && loopback)) return { ok: false, reason: NOT_SCANNABLE };
	if (!literal && isLocalName(host) && !allowLoopback) return { ok: false, reason: NOT_SCANNABLE };
	if (!anyPort && !ALLOWED_PORTS.has(url.port) && !(allowLoopback && loopback)) return { ok: false, reason: "Only the standard web ports 80 and 443 can be scanned." };
	return { ok: true, url };
};

export type Resolved = { address: string; family: number };

export type Resolver = (host: string) => Promise<Resolved[]>;

export const systemResolver: Resolver = (host) => lookup(host, { all: true });

// Resolve once, check every address, and return the one to connect to. The caller must connect to exactly this address
// (not resolve the name again), otherwise a hostile DNS server could answer differently the second time.
export const resolveSafe = async (host: string, allowLoopback: boolean, resolver: Resolver = systemResolver): Promise<Resolved> => {
	const found = await resolver(bareHost(host));
	if (found.length === 0) throw new Error("host did not resolve");
	for (const { address } of found) {
		if (typeof address !== "string" || (isBlockedAddress(address) && !(allowLoopback && isLoopback(address)))) throw new BlockedAddressError("host resolves to a blocked address");
	}
	return found[0];
};

export const assertResolvedSafe = async (host: string, allowLoopback: boolean, resolver: Resolver = systemResolver): Promise<void> => {
	await resolveSafe(host, allowLoopback, resolver);
};

// Ports 80 and 443 only; any port when loopback is allowed and the checked address is loopback.
export const portAllowed = (url: URL, address: string, allowLoopback: boolean): boolean => ALLOWED_PORTS.has(url.port) || (allowLoopback && isLoopback(address));
