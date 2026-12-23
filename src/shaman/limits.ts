export type Rule = { max: number; windowMs: number; name: string };

// limit is the name of the rule that decides the wait.
export type Verdict = { allowed: true } | { allowed: false; nextAllowedAt: number; limit: string };

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

// Per site, rolling: one fresh run in 3 hours and seven in 7 days.
export const RULES: readonly Rule[] = [
	{ max: 1, windowMs: 3 * HOUR_MS, name: "3h" },
	{ max: 7, windowMs: 7 * DAY_MS, name: "7d" },
];

// times are the starts of earlier fresh runs of one site. A run at t counts until t + windowMs, and a new run is allowed
// at exactly that moment. When several rules are full, the latest moment wins. Pure; the clock is passed in.
export const checkLimits = (times: readonly number[], now: number, rules: readonly Rule[] = RULES): Verdict => {
	const waits = rules.flatMap(({ max, windowMs, name }) => {
		const recent = times.filter((t) => now - t < windowMs).sort((a, b) => a - b);
		return recent.length >= max ? [{ at: recent[recent.length - max] + windowMs, name }] : [];
	});
	if (waits.length === 0) return { allowed: true };
	const last = waits.reduce((a, b) => (b.at > a.at ? b : a));
	return { allowed: false, nextAllowedAt: last.at, limit: last.name };
};

// Checks left in the longest window, which is the week. Pure.
export const checksLeft = (times: readonly number[], now: number, rules: readonly Rule[] = RULES): { left: number; max: number } => {
	const week = rules.reduce((a, b) => (b.windowMs > a.windowMs ? b : a));
	return { left: Math.max(0, week.max - times.filter((t) => now - t < week.windowMs).length), max: week.max };
};

export const DEFAULT_CACHE_MS = 15 * 60 * 1000;

// Seconds from the environment. Never longer than the shortest limit window, so a retry after changes is always fresh.
export const cacheMsFrom = (seconds: string | undefined, rules: readonly Rule[] = RULES): number => {
	const n = Number(seconds);
	const ms = seconds !== undefined && seconds.trim() !== "" && Number.isFinite(n) && n >= 0 ? Math.floor(n * 1000) : DEFAULT_CACHE_MS;
	return Math.min(ms, Math.min(...rules.map((r) => r.windowMs)) - 1);
};
