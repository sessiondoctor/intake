export type RateLimiter = { allow: (client: string, nowMs: number) => boolean };

const MAX_CLIENTS = 10000;

// Sliding window per client. Pure apart from its own table; the clock is passed in.
export const createRateLimiter = (limit: number, windowMs: number): RateLimiter => {
	const hits = new Map<string, number[]>();
	return {
		allow: (client, nowMs) => {
			if (hits.size >= MAX_CLIENTS) {
				for (const [k, v] of hits) if (v.every((t) => nowMs - t >= windowMs)) hits.delete(k);
				if (hits.size >= MAX_CLIENTS) return false;
			}
			const recent = (hits.get(client) ?? []).filter((t) => nowMs - t < windowMs);
			if (recent.length >= limit) {
				hits.set(client, recent);
				return false;
			}
			hits.set(client, [...recent, nowMs]);
			return true;
		},
	};
};
