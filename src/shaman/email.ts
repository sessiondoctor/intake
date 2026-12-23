import type { AuditReport, Finding, Group, Status } from "../audit/types";
import type { Mail } from "../mail";
import { adviceFor, failedIn } from "./advice";
import { GROUPS, countFindings } from "./first";
import type { Counts } from "./first";

export const SITE_URL = "https://sessiondoctor.com";
export const CONTACT = "hello@sessiondoctor.com";
// The same price and pay link as the Site Shaman page (FIX_OFFER in site.config.ts of the website repository). Change both together.
export const FIX_AMOUNT = "199 CAD";
export const FIX_PAY_URL = "https://www.paypal.me/tranzium/199CAD";
export const PACKAGES_URL = "https://devan.pw/?utm_source=sessiondoctor.com&utm_medium=email&utm_content=shaman";
export const SENDER = "Sent by SessionDoctor, a service by Devan Penner-Woelk, 14 Columbia Street, St. Catharines, Ontario, L2R 5H6, Canada. hello@sessiondoctor.com";

const GROUP_TITLES: Record<Group, string> = { found: "FOUND", read: "READ", "acted-on": "ACTED ON" };

const some = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}.`;

// Pure: the count line. What could not be checked is named only when there is some, so no item goes missing from the counts.
export const countLine = (c: Counts): string =>
	[`${c.passed} passed.`, some(c.failed, "needs work", "need work"), some(c.optional, "optional extra", "optional extras"), ...(c.unchecked > 0 ? [`${c.unchecked} could not be checked.`] : [])].join(" ");

export const dateWords = (iso: string): string => new Intl.DateTimeFormat("en-CA", { dateStyle: "long", timeZone: "UTC" }).format(new Date(iso));

export const stopUrl = (code: string): string => `${SITE_URL}/unsubscribe/?ref=${code}`;

const footer = (code: string): string[] => ["--", SENDER, "You, or someone who typed your address, asked for this report.", `To stop these emails: ${stopUrl(code)}`];

const failedAll = (report: AuditReport): Finding[] => GROUPS.flatMap((g) => failedIn(report.findings, g));

// Pure: the list to paste into an agent. Only our own sentences and the website name: text read from the website could carry
// instructions for the agent of the reader, so no evidence is ever put here.
export const fixList = (report: AuditReport): string =>
	[
		`You are helping the owner of ${report.site}. An audit on ${dateWords(report.takenAt)} found the items below. For each one: find the place in the site source, propose the change, and wait for the owner to approve before you publish. Do not invent facts. Ask the owner for hours, phone numbers and addresses.`,
		"",
		...failedAll(report).map((f, i) => `${i + 1}. ${adviceFor(f.id)?.todo ?? f.text}`),
	].join("\n");

const failedLines = (f: Finding): string[] => {
	const advice = adviceFor(f.id);
	return advice === undefined ? [`- ${f.text}`] : [`- (${advice.effort}) ${f.text}`, `  What to do: ${advice.todo}`];
};

const section = (report: AuditReport, group: Group): string[] => {
	const part = (title: string, items: readonly Finding[], lines: (f: Finding) => string[]): string[] => (items.length === 0 ? [] : [title, ...items.flatMap(lines), ""]);
	const of = (status: Status): Finding[] => report.findings.filter((f) => f.group === group && f.status === status);
	const plain = (f: Finding): string[] => [`- ${f.text}`];
	return [
		GROUP_TITLES[group],
		"",
		...part("Fail", failedIn(report.findings, group), failedLines),
		...part("Optional", of("optional"), plain),
		...part("Pass", of("pass"), plain),
		...part("Could not check", of("could-not-check"), plain),
		...part("Not applicable", of("not-applicable"), plain),
	];
};

// A PayPal.Me payment carries no reference of ours, only the note the payer writes.
const payNote = (site: string): string => `Write ${site} in the PayPal note, so that I know which website to fix.`;

const hire = (site: string): string[] => [
	"WANT IT DONE FOR YOU?",
	"",
	"I am Devan. I go through your report and fix the failed items on your website.",
	`${FIX_AMOUNT} for each of the first five websites. Full refund if I cannot do it.`,
	`Buy the fix, ${FIX_AMOUNT}: ${FIX_PAY_URL}`,
	payNote(site),
	"After you pay, I reply by email within 2 business days to arrange access.",
	`See my other packages: ${PACKAGES_URL}`,
	"Or reply to this email with a question.",
	"",
];

const withStop = (mail: { to: string; subject: string; text: string }, code: string): Mail => ({ ...mail, replyTo: CONTACT, headers: { "List-Unsubscribe": `<${stopUrl(code)}>` } });

// Pure. With nothing failed there is nothing to fix, so the fix list and the offer are left out.
export const reportEmail = (to: string, report: AuditReport, code: string): Mail => {
	const counts = countFindings(report.findings);
	const fix = counts.failed === 0 ? ["Nothing failed, so there is no fix list.", ""] : ["GIVE THIS TO YOUR AGENT", "", "Copy the text between the lines.", "----------", fixList(report), "----------", "", ...hire(report.site)];
	const text = [
		`Report for ${report.site}`,
		"",
		countLine(counts),
		`Checked on ${dateWords(report.takenAt)} (UTC).`,
		"",
		...GROUPS.flatMap((g) => section(report, g)),
		...fix,
		"WHAT THIS AUDIT DID NOT LOOK AT",
		"",
		...report.notChecked.map((n) => `- ${n}`),
		"",
		...footer(code),
	].join("\n");
	return withStop({ to, subject: `Your Site Shaman report for ${report.site}`, text }, code);
};

export const followUpEmail = (to: string, site: string, code: string): Mail =>
	withStop(
		{
			to,
			subject: `How did your agent do with ${site}?`,
			text: [
				`A week ago you asked for a Site Shaman report for ${site}. Did the fixes work out?`,
				"",
				`You can check again for free: ${SITE_URL}/shaman/`,
				"",
				`If your agent got stuck, or you do not have one, I can do it for you for ${FIX_AMOUNT}: ${FIX_PAY_URL}`,
				payNote(site),
				"",
				"Questions? Reply to this email.",
				"",
				"Devan",
				"",
				...footer(code),
			].join("\n"),
		},
		code,
	);

export const ownerNote = (site: string, failed: number, email: string): Mail => ({
	to: CONTACT,
	subject: `Site Shaman lead: ${site}`,
	text: [`Website: ${site}`, `Failed items: ${failed}`, `Address: ${email}`, "", "This person asked for the full report. It was sent."].join("\n"),
	replyTo: email,
});
