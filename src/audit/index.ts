import { NOT_CHECKED } from "./copy";
import { fileFindings } from "./files";
import { pageFindings, pageView } from "./page";
import type { AuditInput, AuditReport, Finding, Group } from "./types";

export type { AuditInput, AuditReport, Finding } from "./types";

const ORDER: Group[] = ["found", "read", "acted-on"];

export const auditSite = (input: AuditInput): AuditReport => {
	const view = pageView(input.home);
	const all = [...fileFindings(input.files, input.home?.headers ?? null), ...pageFindings(view)];
	const findings: Finding[] = ORDER.flatMap((g) => all.filter((f) => f.group === g));
	return { site: input.site, takenAt: input.takenAt, findings, notChecked: [...NOT_CHECKED] };
};
