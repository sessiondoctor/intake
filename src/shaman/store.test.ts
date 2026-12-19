import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DAY_MS } from "./limits";
import { RETENTION_MS, isFresh, purgeFile, readRows, retain } from "./store";

const NOW = Date.UTC(2026, 11, 20);
let dir: string;
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), "shaman-store-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("retention (pure)", () => {
	test("30 days", () => {
		expect(RETENTION_MS).toBe(30 * DAY_MS);
	});
	test("a row is fresh until it is 30 days old", () => {
		expect(isFresh({ at: NOW - RETENTION_MS + 1 }, NOW)).toBe(true);
		expect(isFresh({ at: NOW - RETENTION_MS }, NOW)).toBe(false);
		for (const bad of [null, undefined, 5, "x", {}, { at: "1" }]) expect(isFresh(bad, NOW)).toBe(false);
	});
	test("retain keeps fresh rows in order and leaves the input alone", () => {
		const rows = [{ at: NOW - 40 * DAY_MS, n: 1 }, { at: NOW - DAY_MS, n: 2 }, { at: NOW, n: 3 }];
		expect(retain(rows, NOW).map((r) => r.n)).toEqual([2, 3]);
		expect(rows.length).toBe(3);
	});
});

describe("files", () => {
	test("readRows skips damaged lines and a missing file is empty", () => {
		expect(readRows(dir, "a.jsonl")).toEqual([]);
		writeFileSync(join(dir, "a.jsonl"), '{"at":1}\nnot json\n\n3\n{"at":2}\n');
		expect(readRows(dir, "a.jsonl")).toEqual([{ at: 1 }, { at: 2 }]);
	});
	test("purgeFile removes old and damaged lines, keeps the rest byte for byte, and leaves no temp file", () => {
		const fresh = JSON.stringify({ at: NOW - DAY_MS, email: "a@b.example" });
		writeFileSync(join(dir, "r.jsonl"), [JSON.stringify({ at: NOW - 31 * DAY_MS }), fresh, "garbage", JSON.stringify({ at: NOW - 100 * DAY_MS })].join("\n") + "\n");
		expect(purgeFile(dir, "r.jsonl", NOW)).toBe(3);
		expect(readFileSync(join(dir, "r.jsonl"), "utf8")).toBe(fresh + "\n");
		expect(existsSync(join(dir, "r.jsonl.tmp"))).toBe(false);
		appendFileSync(join(dir, "r.jsonl"), JSON.stringify({ at: NOW }) + "\n");
		expect(readRows(dir, "r.jsonl").length).toBe(2);
	});
	test("purgeFile with nothing old does not touch the file, and a missing file is zero", () => {
		const text = JSON.stringify({ at: NOW }) + "\n";
		writeFileSync(join(dir, "r.jsonl"), text);
		const before = Bun.file(join(dir, "r.jsonl")).lastModified;
		expect(purgeFile(dir, "r.jsonl", NOW)).toBe(0);
		expect(Bun.file(join(dir, "r.jsonl")).lastModified).toBe(before);
		expect(purgeFile(dir, "none.jsonl", NOW)).toBe(0);
	});
	test("a file emptied by the purge stays a file", () => {
		writeFileSync(join(dir, "r.jsonl"), JSON.stringify({ at: NOW - 40 * DAY_MS }) + "\n");
		expect(purgeFile(dir, "r.jsonl", NOW)).toBe(1);
		expect(readFileSync(join(dir, "r.jsonl"), "utf8")).toBe("");
	});
});
