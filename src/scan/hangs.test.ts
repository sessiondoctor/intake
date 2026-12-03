import { afterEach, describe, expect, test } from "bun:test";
import { createServer } from "node:net";
import type { Server, Socket } from "node:net";
import { brotliCompressSync, deflateSync, gzipSync } from "node:zlib";
import { scanSite } from "./index";

const LOCAL = { allowLoopback: true } as const;
const PAGE = Buffer.from("<title>Zipped</title>" + "x".repeat(2000));
const GZ = gzipSync(PAGE);
const BODIES: Record<string, Buffer> = { gzip: GZ, deflate: deflateSync(PAGE), br: brotliCompressSync(PAGE) };

let raw: Server | undefined;
let sockets: Socket[] = [];

// A bare TCP server, so a response can be cut off or stalled at exactly the wanted byte.
const rawServer = async (onConnect: (s: Socket) => void): Promise<number> => {
	sockets = [];
	raw = createServer((s) => {
		sockets.push(s);
		s.on("error", () => undefined);
		s.once("data", () => onConnect(s));
	});
	await new Promise<void>((r) => raw!.listen(0, "127.0.0.1", r));
	return (raw.address() as { port: number }).port;
};

const head = (encoding: string, length = 100000) => `HTTP/1.1 200 OK\r\ncontent-type: text/html\r\ncontent-encoding: ${encoding}\r\ncontent-length: ${length}\r\nconnection: close\r\n\r\n`;

const timed = async <T>(p: Promise<T>) => {
	const started = performance.now();
	const value = await p;
	return { value, ms: performance.now() - started };
};

afterEach(() => {
	for (const s of sockets) s.destroy();
	raw?.close();
	raw = undefined;
});

describe("D1: compressed bodies that never finish", () => {
	for (const encoding of ["gzip", "deflate", "br"]) {
		test(`a ${encoding} response that stalls after a few bytes ends with a timeout result`, async () => {
			const port = await rawServer((s) => {
				s.write(head(encoding));
				s.write(BODIES[encoding].subarray(0, 12));
			});
			const { value, ms } = await timed(scanSite(`http://127.0.0.1:${port}/`, { ...LOCAL, requestMs: 400, totalMs: 5000 }));
			expect(value).toEqual({ ok: false, error: "The site took too long to answer." });
			expect(ms).toBeLessThan(2000);
		});
	}

	test("a gzip response whose connection is dropped mid-stream ends with an error result", async () => {
		const port = await rawServer((s) => {
			s.write(head("gzip"));
			s.write(GZ.subarray(0, 20), () => s.destroy());
		});
		const { value, ms } = await timed(scanSite(`http://127.0.0.1:${port}/`, { ...LOCAL, requestMs: 5000, totalMs: 10000 }));
		expect(value.ok).toBe(false);
		expect(ms).toBeLessThan(2000);
	});

	test("the total budget ends a gzip scan even when each request timer is long", async () => {
		const port = await rawServer((s) => {
			s.write(head("gzip"));
			s.write(GZ.subarray(0, 20));
		});
		const { value, ms } = await timed(scanSite(`http://127.0.0.1:${port}/`, { ...LOCAL, requestMs: 60000, totalMs: 500 }));
		expect(value.ok).toBe(false);
		expect(ms).toBeLessThan(2500);
	});

	test("a gzip body that ends early (valid start, then a clean close) is an error, not a partial page", async () => {
		const port = await rawServer((s) => {
			s.write(head("gzip", 20));
			s.end(GZ.subarray(0, 20));
		});
		const { value } = await timed(scanSite(`http://127.0.0.1:${port}/`, { ...LOCAL, requestMs: 2000, totalMs: 5000 }));
		expect(value.ok).toBe(false);
	});
});

describe("D2: abort before the error listener, and DNS outside the timers", () => {
	test("a slow name lookup is cut by the total budget, returns an error result, and raises no unhandled error", async () => {
		const resolve = async () => {
			await Bun.sleep(700);
			return [{ address: "127.0.0.1", family: 4 }];
		};
		const { value, ms } = await timed(scanSite("http://slow.test:4000/", { ...LOCAL, resolve, totalMs: 200, requestMs: 5000 }));
		expect(value).toEqual({ ok: false, error: "The site took too long to answer." });
		expect(ms).toBeLessThan(600);
		await Bun.sleep(900);
	});

	test("a slow name lookup is cut by the request timer too", async () => {
		const resolve = async () => {
			await Bun.sleep(700);
			return [{ address: "127.0.0.1", family: 4 }];
		};
		const { value, ms } = await timed(scanSite("http://slow.test:4000/", { ...LOCAL, resolve, totalMs: 5000, requestMs: 200 }));
		expect(value).toEqual({ ok: false, error: "The site took too long to answer." });
		expect(ms).toBeLessThan(600);
		await Bun.sleep(900);
	});

	test("an already expired budget returns an error result without a connection attempt", async () => {
		const resolve = async () => [{ address: "127.0.0.1", family: 4 }];
		const r = await scanSite("http://x.test:4000/", { ...LOCAL, resolve, totalMs: 0 });
		expect(r.ok).toBe(false);
		await Bun.sleep(100);
	});
});
