export type Rule = { max: number; windowMs: number };

export type Verdict = { allowed: true } | { allowed: false; nextAllowedAt: number };

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

// Per site, rolling: one fresh run in 3 hours and seven in 7 days.
export const RULES: readonly Rule[] = [
	{ max: 1, windowMs: 3 * HOUR_MS },
	{ max: 7, windowMs: 7 * DAY_MS },
];

// times are the starts of earlier fresh runs of one site. A run at t counts until t + windowMs, and a new run is allowed
// at exactly that moment. When several rules are full, the latest moment wins. Pure; the clock is passed in.
export const checkLimits = (times: readonly number[], now: number, rules: readonly Rule[] = RULES): Verdict => {
	const waits = rules.flatMap(({ max, windowMs }) => {
		const recent = times.filter((t) => now - t < windowMs).sort((a, b) => a - b);
		return recent.length >= max ? [recent[recent.length - max] + windowMs] : [];
	});
	return waits.length === 0 ? { allowed: true } : { allowed: false, nextAllowedAt: Math.max(...waits) };
};

export const DEFAULT_CACHE_MS = 15 * 60 * 1000;

// Seconds from the environment. Never longer than the shortest limit window, so a retry after changes is always fresh.
export const cacheMsFrom = (seconds: string | undefined, rules: readonly Rule[] = RULES): number => {
	const n = Number(seconds);
	const ms = seconds !== undefined && seconds.trim() !== "" && Number.isFinite(n) && n >= 0 ? Math.floor(n * 1000) : DEFAULT_CACHE_MS;
	return Math.min(ms, Math.min(...rules.map((r) => r.windowMs)) - 1);
};
