import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Mail = { to: string; subject: string; text: string; replyTo?: string; headers?: Record<string, string> };
export type Mailer = (mail: Mail) => Promise<void>;

export const RESEND_URL = "https://api.resend.com/emails";
// The proxy gives up after 30 s and an audit may take 20 s of that.
export const MAIL_TIMEOUT_MS = 8000;

export const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

export type ResendOptions = { apiKey: string; from: string; apiUrl?: string; timeoutMs?: number };

// Errors carry the status only, never the address, the text or a link. The idempotency key stops a repeat of the same mail.
export const resendMailer = (o: ResendOptions): Mailer => async (mail) => {
	const res = await fetch(o.apiUrl ?? RESEND_URL, {
		method: "POST",
		headers: { authorization: `Bearer ${o.apiKey}`, "content-type": "application/json", "idempotency-key": `shaman-${sha256(`${mail.to}\n${mail.subject}\n${mail.text}`)}` },
		body: JSON.stringify({ from: o.from, to: [mail.to], subject: mail.subject, text: mail.text, ...(mail.replyTo === undefined ? {} : { reply_to: mail.replyTo }), ...(mail.headers === undefined ? {} : { headers: mail.headers }) }),
		signal: AbortSignal.timeout(o.timeoutMs ?? MAIL_TIMEOUT_MS),
	}).catch(() => {
		throw new Error("mail send failed");
	});
	if (!res.ok) throw new Error(`mail send failed: HTTP ${res.status}`);
};

// Dry run: every mail becomes a text file and nothing leaves the machine.
export const fileMailer = (dir: string): Mailer => {
	let n = 0;
	return async (mail) => {
		mkdirSync(dir, { recursive: true });
		const head = [`To: ${mail.to}`, ...(mail.replyTo === undefined ? [] : [`Reply-To: ${mail.replyTo}`]), ...Object.entries(mail.headers ?? {}).map(([k, v]) => `${k}: ${v}`), `Subject: ${mail.subject}`];
		writeFileSync(join(dir, `${Date.now()}-${String(++n).padStart(4, "0")}.txt`), [...head, "", mail.text, ""].join("\n"), { mode: 0o600 });
	};
};

export type MailMode = { mode: "files" | "live" | "off"; mailer: Mailer | null };

// The outbox folder wins over the key, so a dry run can never send. With neither set mail is off, and the page says that
// the email could not be sent.
export const chooseMailer = (env: Record<string, string | undefined>): MailMode => {
	if (env.MAIL_OUTBOX_DIR) return { mode: "files", mailer: fileMailer(env.MAIL_OUTBOX_DIR) };
	if (env.RESEND_API_KEY && env.EMAIL_FROM) return { mode: "live", mailer: resendMailer({ apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM, apiUrl: env.RESEND_API_URL || undefined }) };
	return { mode: "off", mailer: null };
};
