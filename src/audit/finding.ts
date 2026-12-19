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
	return { id, group: COPY[id].group, status, text: COPY[id][status], evidence: e };
};

export const pass = (id: FindingId, evidence: string): Finding => finding(id, "pass", evidence);
export const fail = (id: FindingId, evidence: string): Finding => finding(id, "fail", evidence);
export const unknown = (id: FindingId, evidence: string): Finding => finding(id, "could-not-check", evidence);

export const verdict = (id: FindingId, ok: boolean, evidence: string): Finding => (ok ? pass(id, evidence) : fail(id, evidence));
