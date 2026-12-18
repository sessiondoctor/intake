// Hands a stored submission to the SessionDoctor control plane. Server side only.
// Outcomes go to onboarded.jsonl, append only, so submissions.jsonl is never rewritten.
// Logs hold fixed words and status codes, never an email address, a link or a key.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanOwnerName, submissionId } from "./logic/validate";

export const PACKS = ["restaurant", "contractor", "site", "software", "agency", "shop", "bookkeeping", "property", "appointments"] as const;
export const ONBOARD_TIMEOUT_MS = 15000;
const MAX_BUSINESS_NAME = 200;

export type SubmissionRow = { email: string; ownerName?: string; consentVersion: string; session: string; pack: string; profile: Record<string, unknown> | null; rules: unknown[] | null };
export type OnboardBody = { submission_id: string; business_name: string; pack_id: string; owner_name: string; owner_email: string; consent_version: string; profile: Record<string, unknown>; rules: unknown[] };
export type HandoffConfig = { apiUrl: string; keyFile: string };
export type OnboardOutcome = { ok: true; duplicate: boolean; org_id: string } | { ok: false; permanent: boolean; code: string };
export type Status = "done" | "skipped" | "failed";

export const handoffConfig = (env: Record<string, string | undefined>): HandoffConfig | null => (env.SESSIONDOCTOR_API_URL && env.SESSIONDOCTOR_SERVICE_KEY_FILE ? { apiUrl: env.SESSIONDOCTOR_API_URL, keyFile: env.SESSIONDOCTOR_SERVICE_KEY_FILE } : null);

export const readServiceKey = (file: string): string | null => {
	try {
		const key = JSON.parse(readFileSync(file, "utf8")).service_key;
		return typeof key === "string" && key.length > 0 ? key : null;
	} catch {
		return null;
	}
};

// The interview keeps longer text than the control plane takes (summary 2000 against 500, list items 300 against 200); cut to the control plane limits.
const boundProfile = (profile: Record<string, unknown>): Record<string, unknown> => {
	const out: Record<string, unknown> = { ...profile };
	for (const key of ["name", "kind", "summary"]) if (typeof out[key] === "string") out[key] = (out[key] as string).slice(0, 500);
	for (const key of ["weekly", "neverList"]) if (Array.isArray(out[key])) out[key] = (out[key] as unknown[]).slice(0, 50).map((x) => (typeof x === "string" ? x.slice(0, 200) : x));
	return out;
};

// Pure. Null when there is nothing to onboard: no profile name, or a pack the control plane does not know.
export const buildOnboardBody = (row: SubmissionRow): OnboardBody | null => {
	const name = typeof row.profile?.name === "string" ? row.profile.name.trim().slice(0, MAX_BUSINESS_NAME) : "";
	if (row.profile === null || name === "" || !(PACKS as readonly string[]).includes(row.pack)) return null;
	return {
		submission_id: submissionId(row.session, row.email),
		business_name: name,
		pack_id: row.pack,
		owner_name: (row.ownerName === undefined ? null : cleanOwnerName(row.ownerName)) ?? (row.email.split("@")[0] || "owner"),
		owner_email: row.email,
		consent_version: row.consentVersion,
		profile: boundProfile(row.profile),
		rules: row.rules ?? [],
	};
};

// Permanent: the control plane refused this body (400) or the owner email is taken (409); asking again cannot help.
export const callOnboard = async (cfg: { apiUrl: string; serviceKey: string; timeoutMs?: number }, body: OnboardBody): Promise<OnboardOutcome> => {
	let res: Response;
	try {
		res = await fetch(new URL("/v1/onboard", cfg.apiUrl), { method: "POST", headers: { authorization: `Bearer ${cfg.serviceKey}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(cfg.timeoutMs ?? ONBOARD_TIMEOUT_MS) });
	} catch {
		return { ok: false, permanent: false, code: "unreachable" };
	}
	const data = (await res.json().catch(() => null)) as { org_id?: unknown; duplicate?: unknown; error?: { code?: unknown } } | null;
	if (res.ok && typeof data?.org_id === "string") return { ok: true, duplicate: data.duplicate === true, org_id: data.org_id };
	const code = typeof data?.error?.code === "string" ? data.error.code : `http_${res.status}`;
	return { ok: false, permanent: res.status === 400 || res.status === 409, code };
};

const FILE = "onboarded.jsonl";

export const record = (dataDir: string, submission_id: string, status: Status, code?: string): void => appendFileSync(join(dataDir, FILE), `${JSON.stringify({ submission_id, status, ...(code === undefined ? {} : { code }), at: Date.now() })}\n`);

export const readOnboarded = (dataDir: string): Map<string, Status> => {
	const out = new Map<string, Status>();
	const file = join(dataDir, FILE);
	if (!existsSync(file)) return out;
	for (const line of readFileSync(file, "utf8").split("\n")) {
		try {
			const r = JSON.parse(line);
			if (typeof r.submission_id === "string") out.set(r.submission_id, r.status);
		} catch {
			// a damaged line is skipped
		}
	}
	return out;
};

// One row, start to finish. Returns the recorded status, or null when nothing was recorded (a transient failure, so a retry may succeed).
export const handOff = async (cfg: { apiUrl: string; serviceKey: string }, dataDir: string, row: SubmissionRow): Promise<Status | null> => {
	const body = buildOnboardBody(row);
	if (body === null) {
		record(dataDir, submissionId(row.session, row.email), "skipped");
		return "skipped";
	}
	const outcome = await callOnboard(cfg, body);
	if (outcome.ok) {
		record(dataDir, body.submission_id, "done");
		return "done";
	}
	if (outcome.permanent) {
		record(dataDir, body.submission_id, "failed", outcome.code);
		return "failed";
	}
	console.error(`sessiondoctor intake: onboard not completed (${outcome.code}); the row stays pending`);
	return null;
};

// Rows in submissions.jsonl with no recorded outcome, by submission id. A damaged line is skipped.
export const pendingRows = (dataDir: string): { id: string; row: SubmissionRow }[] => {
	const file = join(dataDir, "submissions.jsonl");
	if (!existsSync(file)) return [];
	const done = readOnboarded(dataDir);
	const out: { id: string; row: SubmissionRow }[] = [];
	const seen = new Set<string>();
	for (const line of readFileSync(file, "utf8").split("\n")) {
		try {
			const row = JSON.parse(line) as SubmissionRow;
			if (typeof row.email !== "string" || typeof row.session !== "string") continue;
			const id = submissionId(row.session, row.email);
			if (!done.has(id) && !seen.has(id)) out.push({ id, row });
			seen.add(id);
		} catch {
			// skipped
		}
	}
	return out;
};
