import { describe, expect, test } from "bun:test";
import { decodeBody, pickCharset } from "./charset";

const enc = (s: string) => new TextEncoder().encode(s);
const bytes = (...n: number[]) => Uint8Array.from(n);

describe("O5: pickCharset", () => {
	test("pickCharset takes only utf-8, utf-16 and windows-1252 from the header", () => {
		expect(pickCharset("text/html; charset=utf-8", enc("x"))).toBe("utf-8");
		expect(pickCharset("text/html; charset=UTF8", enc("x"))).toBe("utf-8");
		expect(pickCharset('text/html; charset="windows-1252"', enc("x"))).toBe("windows-1252");
		for (const label of ["iso-8859-1", "latin1", "us-ascii", "ISO-8859-1"]) expect([label, pickCharset(`text/html; charset=${label}`, enc("x"))]).toEqual([label, "windows-1252"]);
		expect(pickCharset("text/html; charset=utf-16le", enc("x"))).toBe("utf-16le");
		expect(pickCharset("text/html; charset=utf-16be", enc("x"))).toBe("utf-16be");
	});

	test("pickCharset ignores every other label and falls back to utf-8", () => {
		for (const label of ["shift_jis", "gbk", "big5", "euc-kr", "utf-7", "iso-2022-jp", "koi8-r", "x-user-defined", "replacement", "nonsense", "utf-32"]) expect([label, pickCharset(`text/html; charset=${label}`, enc("x"))]).toEqual([label, "utf-8"]);
		expect(pickCharset("", enc("x"))).toBe("utf-8");
		expect(pickCharset("text/html", enc("plain"))).toBe("utf-8");
	});

	test("a byte order mark wins over the header and the meta tag", () => {
		expect(pickCharset("text/html; charset=windows-1252", bytes(0xef, 0xbb, 0xbf, 0x41))).toBe("utf-8");
		expect(pickCharset("text/html; charset=utf-8", bytes(0xff, 0xfe, 0x41, 0))).toBe("utf-16le");
		expect(pickCharset("text/html; charset=utf-8", bytes(0xfe, 0xff, 0, 0x41))).toBe("utf-16be");
	});

	test("with no header charset, a meta tag in the first 1024 bytes is read, limited to the same three", () => {
		expect(pickCharset("text/html", enc('<html><head><meta charset="windows-1252"><title>x'))).toBe("windows-1252");
		expect(pickCharset("text/html", enc("<meta charset=iso-8859-1>"))).toBe("windows-1252");
		expect(pickCharset("text/html", enc('<meta http-equiv="Content-Type" content="text/html; charset=utf-8">'))).toBe("utf-8");
		expect(pickCharset("text/html", enc('<meta charset="shift_jis">'))).toBe("utf-8");
		expect(pickCharset("text/html", enc('<meta charset="utf-16le">'))).toBe("utf-8"); // a page cannot be utf-16 and readable as ASCII markup
		expect(pickCharset("text/html", enc(" ".repeat(1100) + '<meta charset="windows-1252">'))).toBe("utf-8");
		expect(pickCharset("text/html; charset=utf-8", enc('<meta charset="windows-1252">'))).toBe("utf-8"); // the header wins
	});
});

describe("O5: decodeBody", () => {
	test("decodeBody decodes each allowed charset and never throws", () => {
		expect(decodeBody("text/html; charset=utf-8", enc("café 小"))).toBe("café 小");
		expect(decodeBody("text/html; charset=windows-1252", bytes(0x63, 0x61, 0x66, 0xe9, 0x80))).toBe("café€");
		expect(decodeBody("text/html; charset=utf-16le", bytes(0x68, 0, 0x69, 0))).toBe("hi");
		expect(decodeBody("text/html; charset=utf-16be", bytes(0, 0x68, 0, 0x69))).toBe("hi");
		expect(decodeBody("text/html", bytes(0xef, 0xbb, 0xbf, 0x68, 0x69))).toBe("hi");
		expect(decodeBody("text/html; charset=shift_jis", bytes(0x82, 0xa0))).toBe("��".slice(0, 2));
		expect(decodeBody("text/html", bytes())).toBe("");
		expect(typeof decodeBody("text/html; charset=utf-16le", bytes(0x68))).toBe("string");
	});
});
