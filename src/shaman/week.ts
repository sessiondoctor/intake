import { standing } from "./funnel";
import type { ClaimRow, FreeRow } from "./funnel";
import { DAY_MS } from "./limits";
import { retain } from "./store";
import type { ReportRow } from "./store";
import type { StoppedRow } from "./stops";

export type Week = { checks: number; fullReports: number; followUps: number; stops: number };

// Pure: counts only, never an address.
export const summarizeWeek = (reports: readonly ReportRow[], mail: readonly (ClaimRow | FreeRow)[], stopped: readonly StoppedRow[], now: number, windowMs: number = 7 * DAY_MS): Week => {
	const sent = retain(standing(mail), now, windowMs);
	return {
		checks: retain(reports, now, windowMs).length,
		fullReports: sent.filter((r) => r.kind === "report").length,
		followUps: sent.filter((r) => r.kind === "follow-up").length,
		stops: retain(stopped, now, windowMs).length,
	};
};

export const renderWeek = (w: Week, days: number): string => [`Site Shaman, last ${days} days`, `checks\t${w.checks}`, `full reports sent\t${w.fullReports}`, `follow-ups sent\t${w.followUps}`, `stops\t${w.stops}`].join("\n");
