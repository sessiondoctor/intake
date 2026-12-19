import { NOT_SCANNABLE, checkUrl } from "../scan/safety";

export type Site = { site: string; origin: string };

export type SiteCheck = ({ ok: true } & Site) | { ok: false; reason: string };

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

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
	const site = url.port === "" ? host : `${host}:${url.port}`;
	return { ok: true, site, origin: `${url.protocol}//${site}` };
};
