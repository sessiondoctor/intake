// A site chooses its own character set; only three are decoded, so a hostile label cannot pick an exotic decoder.
export type Charset = "utf-8" | "utf-16le" | "utf-16be" | "windows-1252";

const LABELS: Readonly<Record<string, Charset>> = {
	"utf-8": "utf-8",
	utf8: "utf-8",
	"utf-16": "utf-16le",
	"utf-16le": "utf-16le",
	"utf-16be": "utf-16be",
	"windows-1252": "windows-1252",
	"iso-8859-1": "windows-1252",
	latin1: "windows-1252",
	"us-ascii": "windows-1252",
	ascii: "windows-1252",
};

const label = (raw: string | undefined): Charset | undefined => (raw === undefined ? undefined : LABELS[raw.trim().toLowerCase().replace(/^["']|["']$/g, "")]);

const SNIFF_BYTES = 1024;

// Byte order mark first, then the header, then a meta tag in the first 1024 bytes (utf-8 and windows-1252 only), else utf-8.
export const pickCharset = (contentType: string, body: Uint8Array): Charset => {
	if (body[0] === 0xef && body[1] === 0xbb && body[2] === 0xbf) return "utf-8";
	if (body[0] === 0xff && body[1] === 0xfe) return "utf-16le";
	if (body[0] === 0xfe && body[1] === 0xff) return "utf-16be";
	const header = /charset\s*=\s*("[^"]*"|'[^']*'|[^\s;]+)/i.exec(contentType)?.[1];
	if (header !== undefined) return label(header) ?? "utf-8";
	const head = new TextDecoder("windows-1252").decode(body.subarray(0, SNIFF_BYTES));
	const meta = /<meta[^>]{0,300}?charset\s*=\s*["']?([A-Za-z0-9_.:-]+)/i.exec(head)?.[1];
	const found = label(meta);
	return found === "utf-8" || found === "windows-1252" ? found : "utf-8";
};

export const decodeBody = (contentType: string, body: Uint8Array): string => new TextDecoder(pickCharset(contentType, body)).decode(body);
