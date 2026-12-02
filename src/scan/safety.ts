import { lookup } from "node:dns/promises";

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

const parseV6 = (input: string): number[] | null => {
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

const blockedV4 = ([a, b, c]: number[]): boolean =>
	a === 0 ||
	a === 10 ||
	a === 127 ||
	a >= 224 ||
	(a === 100 && b >= 64 && b <= 127) ||
	(a === 169 && b === 254) ||
	(a === 172 && b >= 16 && b <= 31) ||
	(a === 192 && b === 168) ||
	(a === 192 && b === 0 && c === 0) ||
	(a === 198 && (b === 18 || b === 19));

const v4Of = (hi: number, lo: number): number[] => [hi >> 8, hi & 255, lo >> 8, lo & 255];

export const isBlockedAddress = (ip: string): boolean => {
	const v4 = parseV4(ip);
	if (v4) return blockedV4(v4);
	const g = parseV6(ip);
	if (!g) return true;
	const first5Zero = g.slice(0, 5).every((x) => x === 0);
	if (first5Zero && g[5] === 0xffff) return blockedV4(v4Of(g[6], g[7]));
	if (first5Zero) return true; // ::, ::1, and the other ::/80 forms
	if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return blockedV4(v4Of(g[6], g[7])); // NAT64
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

export const checkUrl = (raw: string, allowLoopback = false): UrlCheck => {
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
	if (literal && isBlockedAddress(host) && !(allowLoopback && loopback)) return { ok: false, reason: "That address is not public, so it cannot be scanned." };
	if (!literal && isLocalName(host) && !allowLoopback) return { ok: false, reason: "That address is not public, so it cannot be scanned." };
	if (!ALLOWED_PORTS.has(url.port) && !(allowLoopback && loopback)) return { ok: false, reason: "Only the standard web ports 80 and 443 can be scanned." };
	return { ok: true, url };
};

export const assertResolvedSafe = async (host: string, allowLoopback: boolean): Promise<void> => {
	const name = bareHost(host);
	const found = await lookup(name, { all: true });
	if (found.length === 0) throw new Error("host did not resolve");
	for (const { address } of found) {
		if (isBlockedAddress(address) && !(allowLoopback && isLoopback(address))) throw new BlockedAddressError("host resolves to a blocked address");
	}
};
