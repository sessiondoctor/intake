import { existsSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { sha256 } from "../mail";
import { DAY_MS } from "./limits";
import { purgeFile, readRows, retain } from "./store";

export const CODES_FILE = "audit-stop-codes.jsonl";
export const STOPPED_FILE = "audit-stopped.jsonl";
// A stop link keeps working for 90 days, longer than the request itself is kept.
export const CODE_RETENTION_MS = 90 * DAY_MS;

export type CodeRow = { code: string; who: string; at: number };
export type StoppedRow = { who: string; at: number };

// An address is kept here only as a hash, so the stop outlives the 30 days of the request without keeping the address.
export const whoIs = (email: string): string => sha256(email.trim().toLowerCase());

const LINE = /^([A-Za-z0-9_-]{8,64}),/;

// Pure: the codes in the file the unsubscribe page writes (code,time on each line).
export const stopCodes = (text: string): string[] => text.split("\n").flatMap((l) => LINE.exec(l)?.[1] ?? []);

// No file yet means nobody has stopped. A missing folder or an unset path is a setup mistake: it throws, so nothing is sent.
const readStopFile = (file: string | undefined): string => {
	if (file === undefined || !existsSync(dirname(file))) throw new Error("the unsubscribe list cannot be read");
	return existsSync(file) ? readFileSync(file, "utf8") : "";
};

export type StopOptions = { dataDir: string; now: () => number; file: string | undefined; append: (name: string, row: unknown) => void };

export const createStops = (o: StopOptions) => {
	let codes = retain(readRows<CodeRow>(o.dataDir, CODES_FILE), o.now(), CODE_RETENTION_MS);
	const stopped = new Set(readRows<StoppedRow>(o.dataDir, STOPPED_FILE).map((r) => r.who));
	// Reads the list and remembers every address behind a stopped code. Throws when the list cannot be read.
	const sync = (): void => {
		const seen = new Set(stopCodes(readStopFile(o.file)));
		for (const { code, who } of codes) {
			if (!seen.has(code) || stopped.has(who)) continue;
			o.append(STOPPED_FILE, { who, at: o.now() } satisfies StoppedRow);
			stopped.add(who);
		}
	};
	return {
		sync,
		isStopped: (email: string): boolean => stopped.has(whoIs(email)),
		remember: (code: string, email: string): void => {
			const row: CodeRow = { code, who: whoIs(email), at: o.now() };
			o.append(CODES_FILE, row);
			codes.push(row);
		},
		purge: (): void => {
			codes = retain(codes, o.now(), CODE_RETENTION_MS);
			purgeFile(o.dataDir, CODES_FILE, o.now(), CODE_RETENTION_MS);
		},
	};
};
