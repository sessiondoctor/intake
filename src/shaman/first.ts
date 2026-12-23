import type { AuditReport, Finding, Group } from "../audit/types";
import { failedIn } from "./advice";

export const GROUPS: readonly Group[] = ["found", "read", "acted-on"];

export type Counts = { passed: number; failed: number; optional: number; unchecked: number };

// How many failed and optional items of a group are left out of the answer.
export type Hidden = { failed: number; optional: number };

export type FirstResult = { report: AuditReport; counts: Counts; hidden: Record<Group, Hidden> };

export const countFindings = (findings: readonly Finding[]): Counts => {
	const count = (status: Finding["status"]): number => findings.filter((f) => f.status === status).length;
	return { passed: count("pass"), failed: count("fail"), optional: count("optional"), unchecked: count("could-not-check") };
};

// Pure: the answer without an email. In each group: the failed item to fix first, then all that passed, could not be checked or does
// not apply. The other failed items and the optional ones are counts, and are not in the answer.
export const firstResult = (report: AuditReport): FirstResult => {
	const open = (f: Finding): boolean => f.status !== "fail" && f.status !== "optional";
	const groups = GROUPS.map((group) => ({ group, all: report.findings.filter((f) => f.group === group), failed: failedIn(report.findings, group) }));
	return {
		report: { ...report, findings: groups.flatMap((g) => [...g.failed.slice(0, 1), ...g.all.filter(open)]) },
		counts: countFindings(report.findings),
		hidden: Object.fromEntries(groups.map((g) => [g.group, { failed: Math.max(0, g.failed.length - 1), optional: g.all.filter((f) => f.status === "optional").length }])) as Record<Group, Hidden>,
	};
};
