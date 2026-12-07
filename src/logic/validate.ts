// Checks and cleaning for what the browser sends to /event and /submit. Pure: no clock, no files.

export const SESSION_PATTERN = /^[A-Za-z0-9._:-]{1,100}$/;

export const isSession = (v: unknown): v is string => typeof v === "string" && SESSION_PATTERN.test(v);

const DAY_MS = 24 * 60 * 60 * 1000;

// A time stamp from the browser is only a hint: whole milliseconds, never negative, at most one day ahead of the server clock.
export const clampAt = (v: unknown, nowMs: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.floor(Math.min(Math.max(v, 0), nowMs + DAY_MS)) : nowMs);

// Control characters and the line separators U+2028 and U+2029 become spaces; a leading = + - @ (spreadsheet formula starts) is removed.
// C0 and C1 controls plus the line separators U+2028 and U+2029 (built from code points so the source holds no invisible characters)
const CONTROL = new RegExp("[\x00-\x1F\x7F-\x9F" + String.fromCharCode(0x2028, 0x2029) + "]", "g");

export const neutralize = (s: string): string =>
	s
		.replace(CONTROL, " ")
		.replace(/^[\s=+\-@]+/, "")
		.trim();

// Remembers a key, forgetting the oldest ones past max. Returns true when the key was already there.
export const rememberBounded = (set: Set<string>, key: string, max: number): boolean => {
	if (set.has(key)) return true;
	set.add(key);
	while (set.size > max) set.delete(set.values().next().value as string);
	return false;
};

const text = (v: unknown, max: number): string | null => (typeof v === "string" ? neutralize(v.slice(0, max * 2)).slice(0, max) : null);

const textList = (v: unknown, count: number, max: number): string[] | null => {
	if (!Array.isArray(v) || v.length > count) return null;
	const out = v.map((x) => text(x, max));
	return out.every((x): x is string => x !== null) ? out : null;
};

const isPlain = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

export type StoredProfile = { name?: string; kind?: string; summary?: string; weekly?: string[]; neverList?: string[] };

// null means the shape is wrong (the caller answers 400). Unknown keys are dropped.
export const cleanProfile = (v: unknown): StoredProfile | null => {
	if (!isPlain(v)) return null;
	const out: StoredProfile = {};
	for (const [key, max] of [["name", 200], ["kind", 200], ["summary", 2000]] as const) {
		if (v[key] === undefined) continue;
		const t = text(v[key], max);
		if (t === null) return null;
		out[key] = t;
	}
	for (const key of ["weekly", "neverList"] as const) {
		if (v[key] === undefined) continue;
		const l = textList(v[key], 50, 300);
		if (l === null) return null;
		out[key] = l;
	}
	return out;
};

const STATUSES = ["proposed", "confirmed", "adjusted", "discarded"];
const RULE_ID = /^[A-Za-z0-9_-]{1,100}$/;
const PARAM_KEY = /^[A-Za-z0-9_]{1,50}$/;

export type StoredRule = { id: string; text?: string; status?: string; params?: Record<string, number>; note?: string };

export const cleanRules = (v: unknown): StoredRule[] | null => {
	if (!Array.isArray(v) || v.length > 100) return null;
	const out: StoredRule[] = [];
	for (const r of v) {
		if (!isPlain(r) || typeof r.id !== "string" || !RULE_ID.test(r.id)) return null;
		const rule: StoredRule = { id: r.id };
		for (const key of ["text", "note"] as const) {
			if (r[key] === undefined) continue;
			const t = text(r[key], 1000);
			if (t === null) return null;
			rule[key] = t;
		}
		if (r.status !== undefined) {
			if (typeof r.status !== "string" || !STATUSES.includes(r.status)) return null;
			rule.status = r.status;
		}
		if (r.params !== undefined) {
			if (!isPlain(r.params)) return null;
			const entries = Object.entries(r.params);
			if (entries.length > 10 || !entries.every(([k, n]) => PARAM_KEY.test(k) && typeof n === "number" && Number.isFinite(n))) return null;
			rule.params = Object.fromEntries(entries) as Record<string, number>;
		}
		out.push(rule);
	}
	return out;
};

// A stable id for one visitor in one session, for the control plane. A hash, so it holds neither the session nor the email.
export const submissionId = (session: string, email: string): string => `sub_${new Bun.CryptoHasher("sha256").update(`${session}|${email}`).digest("hex").slice(0, 40)}`;

// The owner name: optional, trimmed, 1 to 200 characters of text. Null when present but not usable.
export const cleanOwnerName = (v: unknown): string | null => {
	if (typeof v !== "string" || v.trim().length < 1 || v.trim().length > 200) return null;
	return neutralize(v) || null;
};
