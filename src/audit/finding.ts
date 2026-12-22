import { COPY } from "./copy";
import type { FindingId } from "./copy";
import type { Finding, Status } from "./types";

const MAX_EVIDENCE = 240;

export const clip = (s: string, max = MAX_EVIDENCE): string => {
	const t = s.replace(/\s+/g, " ").trim();
	return t.length > max ? t.slice(0, max - 3) + "..." : t;
};

// A pass without evidence is a bug, so it is refused here rather than reported.
export const finding = (id: FindingId, status: Status, evidence: string): Finding => {
	const e = clip(evidence);
	if (status === "pass" && e === "") throw new Error(`pass without evidence: ${id}`);
	const words: Partial<Record<Status, string>> = COPY[id];
	const shown: Status = status === "fail" && words.optional !== undefined ? "optional" : status;
	return { id, group: COPY[id].group, status: shown, text: words[shown] ?? "", evidence: e };
};

export const pass = (id: FindingId, evidence: string): Finding => finding(id, "pass", evidence);
export const fail = (id: FindingId, evidence: string): Finding => finding(id, "fail", evidence);
export const unknown = (id: FindingId, evidence: string): Finding => finding(id, "could-not-check", evidence);

// Only ids with a sentence for it may be not applicable; the others are refused so a bug cannot hide a failure.
export const notApplicable = (id: FindingId, evidence: string): Finding => {
	if (!("not-applicable" in COPY[id])) throw new Error(`not-applicable has no sentence: ${id}`);
	return finding(id, "not-applicable", evidence);
};

export const verdict = (id: FindingId, ok: boolean, evidence: string): Finding => (ok ? pass(id, evidence) : fail(id, evidence));
