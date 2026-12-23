import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chooseMailer, fileMailer, resendMailer } from "./mail";

const MAIL = { to: "a@person.example", subject: "Hello", text: "Line one\nLine two", replyTo: "hello@sessiondoctor.com", headers: { "List-Unsubscribe": "<https://x.example/>" } };
let dir: string;
let seen: { auth: string | null; key: string | null; body: unknown }[];
let status: number;
let delay: number;
let server: ReturnType<typeof Bun.serve>;
const url = (): string => `http://127.0.0.1:${server.port}/emails`;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "mail-"));
	seen = [];
	status = 200;
	delay = 0;
	server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: async (req) => {
			seen.push({ auth: req.headers.get("authorization"), key: req.headers.get("idempotency-key"), body: await req.json() });
			await Bun.sleep(delay);
			return Response.json({}, { status });
		},
	});
});
afterEach(() => {
	server.stop(true);
	rmSync(dir, { recursive: true, force: true });
});

describe("resend", () => {
	const send = (over = {}) => resendMailer({ apiKey: "key", from: "SessionDoctor <hello@sessiondoctor.com>", apiUrl: url(), ...over });
	test("posts the mail with the key, the reply address, the headers and one key for one mail", async () => {
		await send()(MAIL);
		await send()(MAIL);
		await send()({ to: "a@person.example", subject: "Hello", text: "Other" });
		expect(seen[0]).toMatchObject({ auth: "Bearer key", body: { from: "SessionDoctor <hello@sessiondoctor.com>", to: ["a@person.example"], subject: "Hello", text: "Line one\nLine two", reply_to: "hello@sessiondoctor.com", headers: MAIL.headers } });
		expect(seen[0].key).toBe(seen[1].key);
		expect(seen[2].key).not.toBe(seen[0].key);
		expect(Object.keys(seen[2].body as object)).toEqual(["from", "to", "subject", "text"]);
	});
	test("an error, a timeout and a dead server throw without the address", async () => {
		status = 422;
		await expect(send()(MAIL)).rejects.toThrow(/^mail send failed: HTTP 422$/);
		delay = 300;
		await expect(send({ timeoutMs: 30 })(MAIL)).rejects.toThrow(/^mail send failed$/);
		await expect(send({ apiUrl: "http://127.0.0.1:1/" })(MAIL)).rejects.toThrow(/^mail send failed$/);
	});
});

describe("files and the choice", () => {
	test("a dry run writes one readable file for each mail", async () => {
		const out = join(dir, "outbox");
		const mailer = fileMailer(out);
		await mailer(MAIL);
		await mailer({ to: "b@person.example", subject: "Two", text: "x" });
		const texts = readdirSync(out).sort().map((f) => readFileSync(join(out, f), "utf8"));
		expect(texts).toEqual(["To: a@person.example\nReply-To: hello@sessiondoctor.com\nList-Unsubscribe: <https://x.example/>\nSubject: Hello\n\nLine one\nLine two\n", "To: b@person.example\nSubject: Two\n\nx\n"]);
	});
	test("the outbox wins over the key, half a key is off, and nothing set is off", async () => {
		const live = { RESEND_API_KEY: "k", EMAIL_FROM: "x@y.example", RESEND_API_URL: url() };
		const dry = chooseMailer({ ...live, MAIL_OUTBOX_DIR: dir });
		await dry.mailer!(MAIL);
		expect([dry.mode, seen.length, readdirSync(dir).length]).toEqual(["files", 0, 1]);
		const real = chooseMailer(live);
		await real.mailer!(MAIL);
		expect([real.mode, seen.length]).toEqual(["live", 1]);
		for (const env of [{}, { RESEND_API_KEY: "k" }, { EMAIL_FROM: "x@y.example" }]) expect(chooseMailer(env)).toEqual({ mode: "off", mailer: null });
		expect(existsSync(join(dir, "outbox"))).toBe(false);
	});
});
