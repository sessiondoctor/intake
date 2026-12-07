// A real SessionDoctor control plane for tests: the sibling sessiondoctor-api code, a temporary database, an ephemeral port.
// The API folder is SESSIONDOCTOR_API_DIR, else the nearest sibling named sessiondoctor-api above this folder.
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

export const apiDir = (): string => {
	if (process.env.SESSIONDOCTOR_API_DIR) return resolve(process.env.SESSIONDOCTOR_API_DIR);
	for (let dir = import.meta.dir; dirname(dir) !== dir; dir = dirname(dir)) {
		const sibling = join(dir, "sessiondoctor-api");
		if (existsSync(join(sibling, "src", "onboard.ts"))) return sibling;
	}
	throw new Error("sessiondoctor-api not found; set SESSIONDOCTOR_API_DIR");
};

export type TestApi = {
	url: string;
	keyFile: string;
	mails: { to: string; subject: string; text: string }[];
	tenants: () => { org_id: string; business_name: string }[];
	stop: () => void;
};

export const startApi = async (): Promise<TestApi> => {
	const root = apiDir();
	const load = (path: string) => import(`file:///${join(root, path).replaceAll("\\", "/")}`);
	const [{ fixture, NOW }, { bearerAuthenticator }, { createHandler }, { createServiceKey }, { createValidator }] = await Promise.all([load("test/fixture.ts"), load("src/auth.ts"), load("src/server.ts"), load("src/servicekey.ts"), load("src/validate.ts")]);
	const f = await fixture();
	const mails: TestApi["mails"] = [];
	const key = createServiceKey(f.db, "intake", NOW);
	const handler = createHandler({ ...f.cp, authenticate: bearerAuthenticator(f.db), validate: createValidator(), web: { db: f.db, now: f.cp.now, mailer: (m: TestApi["mails"][number]) => void mails.push(m), webUrl: "http://hr.test" } });
	const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: handler });
	const keyFile = join(mkdtempSync(join(tmpdir(), "intake-key-")), "intake-service.json");
	writeFileSync(keyFile, `${JSON.stringify({ name: "intake", service_key: key })}\n`);
	return { url: `http://127.0.0.1:${server.port}`, keyFile, mails, tenants: () => f.db.query("SELECT org_id, business_name FROM tenants").all() as { org_id: string; business_name: string }[], stop: () => void server.stop(true) };
};
