import { randomBytes } from "node:crypto";
import type { AuditReport } from "../audit";
import type { Mail, Mailer } from "../mail";
import { followUpEmail, ownerNote, reportEmail } from "./email";
import { countFindings } from "./first";
import { DAY_MS } from "./limits";
import { createStops } from "./stops";
import { purgeFile, readRows, retain } from "./store";

export const MAIL_FILE = "audit-mail.jsonl";
export const FOLLOW_UP_MS = 7 * DAY_MS;
// The text says "a week ago", so a follow-up that is this late is not sent any more.
export const FOLLOW_UP_END_MS = 14 * DAY_MS;
export const PER_ADDRESS_A_DAY = 3;
export const DEFAULT_DAILY_MAX = 60;
// A report takes two mails: the report and the note to the owner.
const REPORT_MAILS = 2;

type Kind = "report" | "note" | "follow-up";
// Written before the mail is sent, so a crash can lose a mail but never send it twice. A failed send adds a row that frees the claim.
export type ClaimRow = { id: string; at: number; kind: Kind; email: string; site: string; code: string; failed: number };
export type FreeRow = { frees: string; at: number };

export type FunnelOptions = {
	dataDir: string;
	now: () => number;
	append: (name: string, row: unknown) => void;
	mailer: Mailer | null;
	stopFile: string | undefined;
	dailyMax?: number;
	log?: (line: string) => void;
};

export const dailyMaxFrom = (text: string | undefined): number => {
	const n = Number(text);
	return text !== undefined && text.trim() !== "" && Number.isInteger(n) && n >= 0 ? n : DEFAULT_DAILY_MAX;
};

const isFree = (r: ClaimRow | FreeRow): r is FreeRow => "frees" in r;

// Pure: the claims that stand, which are the mails that went out (or were being sent when the server stopped).
export const standing = (rows: readonly (ClaimRow | FreeRow)[]): ClaimRow[] => {
	const freed = new Set(rows.filter(isFree).map((r) => r.frees));
	return rows.filter((r): r is ClaimRow => !isFree(r) && !freed.has(r.id));
};

// Pure: the reports that are due a follow-up. One for each address and website, and only when there was something to fix.
export const dueFollowUps = (rows: readonly ClaimRow[], now: number): ClaimRow[] => {
	const key = (r: ClaimRow): string => `${r.email}\n${r.site}`;
	const done = new Set(rows.filter((r) => r.kind === "follow-up").map(key));
	return rows.filter((r) => {
		const age = now - r.at;
		if (r.kind !== "report" || r.failed === 0 || age < FOLLOW_UP_MS || age >= FOLLOW_UP_END_MS || done.has(key(r))) return false;
		done.add(key(r));
		return true;
	});
};

export const createFunnel = (o: FunnelOptions) => {
	const log = o.log ?? ((line: string) => console.error(`sessiondoctor intake: ${line}`));
	const dailyMax = o.dailyMax ?? DEFAULT_DAILY_MAX;
	let rows = retain(readRows<ClaimRow | FreeRow>(o.dataDir, MAIL_FILE), o.now());
	const stops = createStops({ dataDir: o.dataDir, now: o.now, file: o.stopFile, append: o.append });
	let following = false;

	const add = (row: ClaimRow | FreeRow): void => {
		o.append(MAIL_FILE, row);
		rows.push(row);
	};
	const today = (): ClaimRow[] => standing(rows).filter((r) => o.now() - r.at < DAY_MS);
	const room = (mails: number): boolean => today().length + mails <= dailyMax;

	// The claim is made before anything is awaited, so two requests at once cannot both pass a limit.
	const deliver = async (mailer: Mailer, claim: Omit<ClaimRow, "id" | "at">, mail: Mail): Promise<boolean> => {
		const id = randomBytes(8).toString("hex");
		add({ id, at: o.now(), ...claim });
		try {
			await mailer(mail);
			return true;
		} catch (e) {
			log(`${claim.kind} mail failed: ${e instanceof Error ? e.message : "unknown error"}`);
			add({ frees: id, at: o.now() });
			return false;
		}
	};

	const stopsRead = (): boolean => {
		try {
			stops.sync();
			return true;
		} catch (e) {
			log(`no mail sent: ${e instanceof Error ? e.message : "unknown error"}`);
			return false;
		}
	};

	return {
		// True: the page says "Sent". It is also true when a limit or a stop held the mail back, so nobody can test an address.
		// False: mail is off, failing, or at the daily total. None of these depends on the address.
		sendReport: async (email: string, report: AuditReport): Promise<boolean> => {
			if (o.mailer === null || !stopsRead() || !room(REPORT_MAILS)) return false;
			const mine = today().filter((r) => r.kind === "report" && r.email === email);
			if (stops.isStopped(email) || mine.length >= PER_ADDRESS_A_DAY || mine.some((r) => r.site === report.site)) return true;
			const code = randomBytes(16).toString("hex");
			stops.remember(code, email);
			const claim = { email, site: report.site, code, failed: countFindings(report.findings).failed };
			if (!(await deliver(o.mailer, { kind: "report", ...claim }, reportEmail(email, report, code)))) return false;
			await deliver(o.mailer, { kind: "note", ...claim }, ownerNote(report.site, claim.failed, email));
			return true;
		},
		// Returns how many went out. What did not fit in the daily total or failed is tried again at the next call.
		followUp: async (): Promise<number> => {
			if (o.mailer === null || following) return 0;
			following = true;
			let sent = 0;
			try {
				for (const r of dueFollowUps(standing(rows), o.now())) {
					// The list is read again before every mail: someone may stop while others are being sent.
					if (!stopsRead() || !room(1)) break;
					if (stops.isStopped(r.email)) continue;
					if (await deliver(o.mailer, { kind: "follow-up", email: r.email, site: r.site, code: r.code, failed: r.failed }, followUpEmail(r.email, r.site, r.code))) sent++;
				}
			} finally {
				following = false;
			}
			return sent;
		},
		// Stops are read first: a stop must be remembered before its code can go. With mail off there is no list to read.
		purge: (): void => {
			if (o.mailer !== null) stopsRead();
			rows = retain(rows, o.now());
			purgeFile(o.dataDir, MAIL_FILE, o.now());
			stops.purge();
		},
	};
};
