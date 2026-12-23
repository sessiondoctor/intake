import type { AuditReport, Finding, Group } from "../audit/types";
import { failedIn } from "./advice";

export const GROUPS: readonly Group[] = ["found", "read", "acted-on"];

export type Counts = { passed: number; failed: number; optional: number; unchecked: number };

export type FirstResult = { report: AuditReport; counts: Counts; more: Record<Group, number> };

export const countFindings = (findings: readonly Finding[]): Counts => {
	const count = (status: Finding["status"]): number => findings.filter((f) => f.status === status).length;
	return { passed: count("pass"), failed: count("fail"), optional: count("optional"), unchecked: count("could-not-check") };
};

// Pure: the answer without an email. One failed item for each group; every other item is a count and is not in the answer.
export const firstResult = (report: AuditReport): FirstResult => {
	const failed = GROUPS.map((g) => ({ group: g, items: failedIn(report.findings, g) }));
	return {
		report: { ...report, findings: failed.flatMap((f) => f.items.slice(0, 1)) },
		counts: countFindings(report.findings),
		more: Object.fromEntries(failed.map((f) => [f.group, Math.max(0, f.items.length - 1)])) as Record<Group, number>,
	};
};
