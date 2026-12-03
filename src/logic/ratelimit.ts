import { parseV6 } from "../scan/safety";

export type RateLimiter = { allow: (client: string, nowMs: number) => boolean };

export const MAX_CLIENTS = 10000;

// IPv6 clients are one client per /64 (one network is one customer, and one network can hold 2^64 addresses).
// IPv4-mapped IPv6 counts as the IPv4 address.
export const clientKey = (ip: string): string => {
	const g = ip.includes(":") ? parseV6(ip) : null;
	if (!g) return ip;
	if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
	return g.slice(0, 4).map((x) => x.toString(16)).join(":") + "::/64";
};

// Sliding window per client. When the table is full the least recently used client is dropped, so a flood of new
// addresses cannot lock out everyone. Pure apart from its own table; the clock is passed in.
export const createRateLimiter = (limit: number, windowMs: number, maxClients: number = MAX_CLIENTS): RateLimiter => {
	const hits = new Map<string, number[]>();
	return {
		allow: (client, nowMs) => {
			const recent = (hits.get(client) ?? []).filter((t) => nowMs - t < windowMs);
			hits.delete(client);
			if (hits.size >= maxClients) hits.delete(hits.keys().next().value as string);
			if (recent.length >= limit) {
				hits.set(client, recent);
				return false;
			}
			hits.set(client, [...recent, nowMs]);
			return true;
		},
	};
};
