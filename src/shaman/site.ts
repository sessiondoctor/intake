import { NOT_SCANNABLE, checkUrl } from "../scan/safety";

// alternate is the origin of the www name, tried once when the first origin does not answer well. Absent when there is none.
export type Site = { site: string; origin: string; alternate?: string };

export type SiteCheck = ({ ok: true } & Site) | { ok: false; reason: string };

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const WWW = /^www\.(?=[^.]+\.)/;

// One leading www. goes, and only when a name with a dot is left (www.com stays). Same site for cache, limits and reports.
export const siteName = (host: string): string => host.replace(WWW, "");

// A site is a host name and nothing else: no path, no port, no address literal, no name without a dot. The safety layer
// (checkUrl, then the pinned lookup at fetch time) still decides on private addresses. allowLoopback is for tests only and
// is never read from a request; with it, a loopback address and its port are kept so a local test site can be reached.
export const normalizeSite = (raw: unknown, allowLoopback = false): SiteCheck => {
	if (typeof raw !== "string") return { ok: false, reason: "That does not look like a web address." };
	const text = raw.trim();
	const checked = checkUrl(SCHEME.test(text) ? text : `https://${text}`, allowLoopback);
	if (!checked.ok) return checked;
	const url = checked.url;
	const host = url.hostname.replace(/\.$/, "").toLowerCase();
	const literal = IPV4.test(host) || host.startsWith("[");
	if (!allowLoopback && (literal || !host.includes(".") || url.port !== "")) return { ok: false, reason: NOT_SCANNABLE };
	const bare = siteName(host);
	const at = (name: string) => (url.port === "" ? name : `${name}:${url.port}`);
	const site = at(bare);
	const withWww = !literal && bare.includes(".") && !bare.startsWith("www.");
	return { ok: true, site, origin: `${url.protocol}//${site}`, ...(withWww ? { alternate: `${url.protocol}//${at(`www.${bare}`)}` } : {}) };
};
