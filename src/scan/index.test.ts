import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pickLinks, sameSite, scanSite } from "./index";

type Handler = (req: Request) => Response | Promise<Response>;

let server: ReturnType<typeof Bun.serve>;
let hits: string[];
const base = () => `http://127.0.0.1:${server.port}`;
const html = (body: string, headers: Record<string, string> = {}) => new Response(body, { headers: { "content-type": "text/html; charset=utf-8", ...headers } });
const start = (handler: Handler) => {
	server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: (req) => {
			hits.push(new URL(req.url).pathname);
			return handler(req);
		},
	});
};
const LOCAL = { allowLoopback: true } as const;

beforeEach(() => {
	hits = [];
	delete process.env.SCAN_ALLOW_LOOPBACK;
});
afterEach(() => {
	server.stop(true);
});

const pageWithLinks = (n: number, prefix = "/p") => `<title>Home</title>` + Array.from({ length: n }, (_, i) => `<a href="${prefix}${i}">Page ${i}</a>`).join("");

describe("scanSite", () => {
	test("scanSite reads home and linked same-host pages up to the page cap", async () => {
		start((req) => {
			const p = new URL(req.url).pathname;
			if (p === "/") return html(pageWithLinks(30) + '<a href="https://other.example/x">out</a>');
			return html(`<title>Title ${p}</title>`);
		});
		const r = await scanSite(base() + "/", LOCAL);
		if (!r.ok) throw new Error(r.error);
		expect(r.pages.length).toBe(11);
		expect(r.pages[0].title).toBe("Home");
		expect(r.pages[1].title).toBe("Title /p0");
		expect(r.pages.map((p) => p.url)).not.toContain("https://other.example/x");
		expect(hits.filter((h) => h !== "/robots.txt").length).toBe(11);
		expect(r.headers.https).toBe(false);
		expect(r.truncated).toEqual([]);
	});

	test("scanSite honors maxPages and reports headers", async () => {
		start((req) => (new URL(req.url).pathname === "/" ? html(pageWithLinks(5), { server: "nginx/1.25", "last-modified": "Tue, 01 Dec 2026 10:00:00 GMT" }) : html("<title>x</title>")));
		const r = await scanSite(base(), { ...LOCAL, maxPages: 3 });
		if (!r.ok) throw new Error(r.error);
		expect(r.pages.length).toBe(3);
		expect(r.headers).toEqual({ server: "nginx/1.25", lastModified: "Tue, 01 Dec 2026 10:00:00 GMT", https: false });
	});

	test("scanSite honors robots disallow", async () => {
		start((req) => {
			const p = new URL(req.url).pathname;
			if (p === "/robots.txt") return new Response("User-agent: *\nDisallow: /private\n", { headers: { "content-type": "text/plain" } });
			if (p === "/") return html('<a href="/private/a">a</a><a href="/public">b</a>');
			return html(`<title>${p}</title>`);
		});
		const r = await scanSite(base(), LOCAL);
		if (!r.ok) throw new Error(r.error);
		expect(r.pages.map((p) => new URL(p.url).pathname)).toEqual(["/", "/public"]);
		expect(hits).not.toContain("/private/a");
	});

	test("scanSite still reads the home page when robots.txt disallows everything, and sends the fixed user agent", async () => {
		const agents: string[] = [];
		start((req) => {
			agents.push(req.headers.get("user-agent") ?? "");
			return new URL(req.url).pathname === "/robots.txt" ? new Response("User-agent: *\nDisallow: /\n") : html('<title>Home</title><a href="/a">a</a>');
		});
		const r = await scanSite(base(), LOCAL);
		if (!r.ok) throw new Error(r.error);
		expect(r.pages.length).toBe(1);
		expect(new Set(agents)).toEqual(new Set(["SessionDoctorSiteScan/0.1"]));
	});

	test("scanSite stops at the byte cap and marks truncated", async () => {
		start(() => html("<title>Big</title>" + "<p>x</p>".repeat(100000)));
		const r = await scanSite(base(), { ...LOCAL, maxBytes: 5000 });
		if (!r.ok) throw new Error(r.error);
		expect(r.truncated).toEqual([r.pages[0].url]);
		expect(r.pages[0].title).toBe("Big");
	});

	test("scanSite stops reading a never-ending stream at the cap", async () => {
		let cancelled = false;
		start(
			() =>
				new Response(
					new ReadableStream({
						pull: async (c) => {
							await Bun.sleep(1);
							c.enqueue(new TextEncoder().encode("<p>endless</p>".repeat(100)));
						},
						cancel: () => {
							cancelled = true;
						},
					}),
					{ headers: { "content-type": "text/html" } },
				),
		);
		const r = await scanSite(base(), { ...LOCAL, maxBytes: 20000, requestMs: 4000 });
		if (!r.ok) throw new Error(r.error);
		expect(r.truncated.length).toBe(1);
		await Bun.sleep(50);
		expect(cancelled).toBe(true);
	});

	test("scanSite uses the 1 MiB cap by default", async () => {
		start(() => html("<title>Huge</title>" + "a".repeat(3 * 1024 * 1024)));
		const r = await scanSite(base(), LOCAL);
		if (!r.ok) throw new Error(r.error);
		expect(r.truncated.length).toBe(1);
	});

	test("scanSite refuses a redirect to a blocked address", async () => {
		for (const target of ["http://169.254.169.254/latest/meta-data/", "http://10.0.0.5/", "http://192.168.1.1/", "http://[::ffff:10.0.0.1]/", "file:///etc/passwd", "http://user:pw@127.0.0.1:9/"]) {
			start(() => new Response(null, { status: 302, headers: { location: target } }));
			const r = await scanSite(base(), LOCAL);
			expect([target, r.ok]).toEqual([target, false]);
			server.stop(true);
		}
		start(() => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }));
		const r = await scanSite(base(), LOCAL);
		expect(r).toEqual({ ok: false, error: "That address could not be scanned. Check the spelling; it may not be a public website." });
	});

	test("scanSite refuses an extra page that redirects to a blocked address, and keeps the rest", async () => {
		start((req) => {
			const p = new URL(req.url).pathname;
			if (p === "/") return html('<a href="/evil">e</a><a href="/good">g</a>');
			if (p === "/evil") return new Response(null, { status: 301, headers: { location: "http://169.254.169.254/" } });
			return html("<title>Good</title>");
		});
		const r = await scanSite(base(), LOCAL);
		if (!r.ok) throw new Error(r.error);
		expect(r.pages.map((p) => new URL(p.url).pathname)).toEqual(["/", "/good"]);
	});

	test("scanSite follows at most 3 redirects", async () => {
		start((req) => {
			const p = new URL(req.url).pathname;
			const n = /^\/r(\d+)$/.exec(p);
			if (p === "/robots.txt") return new Response("", { status: 404 });
			if (n) return new Response(null, { status: 302, headers: { location: `/r${Number(n[1]) + 1}` } });
			return html("<title>Landed</title>");
		});
		// /r0 -> /r1 -> /r2 -> /r3 -> /r4 is 4 redirects before a page; /r1 -> /r2 -> /r3 -> /r4 is 3 redirects
		const four = await scanSite(base() + "/r0", LOCAL);
		expect(four).toEqual({ ok: false, error: "That site redirected too many times." });
		server.stop(true);
		start((req) => {
			const p = new URL(req.url).pathname;
			if (p === "/r0") return new Response(null, { status: 302, headers: { location: "/r1" } });
			if (p === "/r1") return new Response(null, { status: 302, headers: { location: "/r2" } });
			if (p === "/r2") return new Response(null, { status: 302, headers: { location: "/r3" } });
			return html("<title>Landed</title>");
		});
		const three = await scanSite(base() + "/r0", LOCAL);
		if (!three.ok) throw new Error(three.error);
		expect(three.pages[0].title).toBe("Landed");
		expect(new URL(three.pages[0].url).pathname).toBe("/r3");
	});

	test("scanSite skips non-HTML", async () => {
		start((req) => {
			const p = new URL(req.url).pathname;
			if (p === "/") return html('<a href="/download">d</a><a href="/data">j</a><a href="/photo.png">img</a><a href="/page">p</a>');
			if (p === "/download") return new Response("%PDF-1.4 <title>Not a page</title>", { headers: { "content-type": "application/pdf" } });
			if (p === "/data") return new Response('{"a":"<title>x</title>"}', { headers: { "content-type": "application/json" } });
			if (p === "/page") return html("<title>Page</title>");
			return new Response("nope", { status: 404 });
		});
		const r = await scanSite(base(), LOCAL);
		if (!r.ok) throw new Error(r.error);
		expect(r.pages.map((p) => p.title)).toEqual(["", "Page"]);
		expect(hits).not.toContain("/photo.png");
	});

	test("scanSite reports a non-HTML home page as an error", async () => {
		start(() => new Response("{}", { headers: { "content-type": "application/json" } }));
		expect(await scanSite(base(), LOCAL)).toEqual({ ok: false, error: "That address did not return a web page." });
	});

	test("scanSite skips error pages and keeps going", async () => {
		start((req) => {
			const p = new URL(req.url).pathname;
			if (p === "/") return html('<a href="/gone">g</a><a href="/oops">o</a><a href="/fine">f</a>');
			if (p === "/gone") return new Response("missing", { status: 404, headers: { "content-type": "text/html" } });
			if (p === "/oops") return new Response("boom", { status: 500, headers: { "content-type": "text/html" } });
			return html("<title>Fine</title>");
		});
		const r = await scanSite(base(), LOCAL);
		if (!r.ok) throw new Error(r.error);
		expect(r.pages.map((p) => new URL(p.url).pathname)).toEqual(["/", "/fine"]);
	});

	test("scanSite handles a page with 10,000 links by fetching at most 10 more pages", async () => {
		start((req) => {
			const p = new URL(req.url).pathname;
			if (p === "/") return html(pageWithLinks(10000) + pageWithLinks(10000, "/p").replace("<title>Home</title>", ""));
			return html(`<title>${p}</title>`);
		});
		const r = await scanSite(base(), LOCAL);
		if (!r.ok) throw new Error(r.error);
		expect(r.pages.length).toBe(11);
		expect(hits.filter((h) => h !== "/robots.txt" && h !== "/").length).toBe(10);
	});

	test("scanSite refuses loopback by default", async () => {
		start(() => html("<title>secret</title>"));
		const r = await scanSite(base());
		expect(r).toEqual({ ok: false, error: "That address could not be scanned. Check the spelling; it may not be a public website." });
		expect(hits).toEqual([]);
		for (const raw of ["http://localhost:" + server.port, "http://[::1]:" + server.port, "http://2130706433:" + server.port, "http://127.1:" + server.port]) expect([raw, (await scanSite(raw)).ok]).toEqual([raw, false]);
		expect(hits).toEqual([]);
	});

	test("scanSite allows loopback through the environment switch only", async () => {
		start(() => html("<title>local</title>"));
		process.env.SCAN_ALLOW_LOOPBACK = "1";
		expect((await scanSite(base())).ok).toBe(true);
		process.env.SCAN_ALLOW_LOOPBACK = "true";
		expect((await scanSite(base())).ok).toBe(false);
		expect((await scanSite(base(), { allowLoopback: false })).ok).toBe(false);
	});

	test("scanSite returns an error result, never throws, on connection failure", async () => {
		start(() => html(""));
		const port = server.port;
		server.stop(true);
		const r = await scanSite(`http://127.0.0.1:${port}/`, LOCAL);
		expect(r).toEqual({ ok: false, error: "Could not reach that site." });
		start(() => html(""));
		for (const bad of ["", "not a url", "ftp://example.com/", "http://user:pw@example.com/", "http://no-such-host.invalid/"]) {
			const x = await scanSite(bad, LOCAL);
			expect([bad, x.ok]).toEqual([bad, false]);
		}
	});

	test("scanSite returns an error result on timeout, for a silent server and for a slow drip", async () => {
		start(() => new Promise<Response>(() => undefined));
		const started = performance.now();
		expect(await scanSite(base(), { ...LOCAL, requestMs: 200 })).toEqual({ ok: false, error: "The site took too long to answer." });
		expect(performance.now() - started).toBeLessThan(2000);
		server.stop(true);
		start(
			() =>
				new Response(
					new ReadableStream({
						pull: async (c) => {
							await Bun.sleep(50);
							c.enqueue(new TextEncoder().encode("<p>drip</p>"));
						},
					}),
					{ headers: { "content-type": "text/html" } },
				),
		);
		const slow = performance.now();
		expect(await scanSite(base(), { ...LOCAL, requestMs: 300, maxBytes: 10_000_000 })).toEqual({ ok: false, error: "The site took too long to answer." });
		expect(performance.now() - slow).toBeLessThan(2000);
	});

	test("scanSite stops at the total time and returns the pages read so far", async () => {
		start(async (req) => {
			const p = new URL(req.url).pathname;
			if (p === "/") return html(pageWithLinks(10));
			await Bun.sleep(150);
			return html(`<title>${p}</title>`);
		});
		const r = await scanSite(base(), { ...LOCAL, totalMs: 500, requestMs: 400 });
		if (!r.ok) throw new Error(r.error);
		expect(r.pages.length).toBeGreaterThan(1);
		expect(r.pages.length).toBeLessThan(11);
	});

	test("scanSite never returns raw HTML or script content", async () => {
		start(() => html('<title>T</title><script>window.secret="SCRIPT-BODY"</script><p>visible</p><!-- COMMENT-BODY -->'));
		const r = await scanSite(base(), LOCAL);
		const text = JSON.stringify(r);
		for (const raw of ["<p>", "<script", "SCRIPT-BODY", "COMMENT-BODY"]) expect(text.includes(raw)).toBe(false);
	});
});

describe("sameSite", () => {
	const s = (a: string, b: string) => sameSite(new URL(a), new URL(b));
	test("sameSite treats www and the bare host as the same site and different ports or subdomains as different", () => {
		expect(s("https://example.com/", "https://www.example.com/a")).toBe(true);
		expect(s("https://WWW.Example.com/", "https://example.com./a")).toBe(true);
		expect(s("http://example.com/", "https://example.com/")).toBe(true);
		expect(s("http://example.com/", "http://example.com:80/")).toBe(true);
		expect(s("https://example.com/", "https://shop.example.com/")).toBe(false);
		expect(s("https://example.com/", "https://www.shop.example.com/")).toBe(false);
		expect(s("https://example.com/", "https://example.com:8443/")).toBe(false);
		expect(s("http://127.0.0.1:3000/", "http://127.0.0.1:3001/")).toBe(false);
		expect(s("https://example.com/", "https://example.org/")).toBe(false);
		expect(s("https://example.com/", "https://example.com.evil.test/")).toBe(false);
	});
});

describe("pickLinks", () => {
	test("pickLinks keeps same-site links, deduplicates, skips the home page and assets, and caps the count", () => {
		const home = new URL("https://example.com/");
		const links = [
			"https://example.com/",
			"https://example.com/a",
			"https://www.example.com/a",
			"https://example.com/a",
			"https://example.com/b.pdf",
			"https://example.com/c.PNG",
			"https://other.com/x",
			"https://shop.example.com/y",
			"https://example.com/d",
			"https://example.com/e",
		].map((href) => ({ href, text: "" }));
		expect(pickLinks(links, home, 3)).toEqual(["https://example.com/a", "https://example.com/d", "https://example.com/e"]);
		expect(pickLinks(links, home, 2)).toEqual(["https://example.com/a", "https://example.com/d"]);
		expect(pickLinks(links, home, 0)).toEqual([]);
	});
});

describe("address pinning (DNS rebinding)", () => {
	const fixtureText = (name: string) => readFileSync(join(import.meta.dir, "fixtures", name), "utf8");
	const LOOPBACK = [{ address: "127.0.0.1", family: 4 }];
	const answer = (table: Record<string, { address: string; family: number }[]>) => {
		const calls: string[] = [];
		const resolve = async (host: string) => {
			calls.push(host);
			return table[host] ?? [];
		};
		return { calls, resolve };
	};

	test("scanSite connects to the checked address and does not resolve the name again", async () => {
		const hosts: string[] = [];
		start((req) => {
			hosts.push(req.headers.get("host") ?? "");
			return html("<title>Pinned</title>");
		});
		const dns = answer({ "pinned.test": LOOPBACK });
		const r = await scanSite(`http://pinned.test:${server.port}/`, { ...LOCAL, resolve: dns.resolve });
		if (!r.ok) throw new Error(r.error);
		expect(r.pages[0].title).toBe("Pinned");
		expect(dns.calls).toEqual(["pinned.test"]);
		expect(hosts).toEqual([`pinned.test:${server.port}`]);
	});

	test("scanSite refuses a name whose answer holds a public-looking address and a loopback address", async () => {
		start(() => html("<title>secret</title>"));
		const dns = answer({ "rebind.test": [{ address: "93.184.216.34", family: 4 }, ...LOOPBACK] });
		const r = await scanSite(`http://rebind.test/`, { resolve: dns.resolve });
		expect(r).toEqual({ ok: false, error: "That address could not be scanned. Check the spelling; it may not be a public website." });
		expect(hits).toEqual([]);
		const reversed = answer({ "rebind.test": [...LOOPBACK, { address: "93.184.216.34", family: 4 }] });
		expect(await scanSite(`http://rebind.test/`, { resolve: reversed.resolve })).toEqual({ ok: false, error: "That address could not be scanned. Check the spelling; it may not be a public website." });
		expect(hits).toEqual([]);
	});

	test("scanSite refuses every blocked kind of answer, even with loopback allowed", async () => {
		start(() => html("<title>secret</title>"));
		for (const address of ["10.0.0.5", "169.254.169.254", "192.168.1.1", "100.64.0.1", "0.0.0.0", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "::ffff:169.254.169.254", "not an address"]) {
			const dns = answer({ "x.test": [{ address, family: address.includes(":") ? 6 : 4 }] });
			const r = await scanSite(`http://x.test:${server.port}/`, { ...LOCAL, resolve: dns.resolve });
			expect([address, r.ok]).toEqual([address, false]);
		}
		expect(hits).toEqual([]);
	});

	test("scanSite checks the name again on every hop and skips a page whose name now answers with a blocked address", async () => {
		let n = 0;
		start((req) => (new URL(req.url).pathname === "/" ? html('<title>Home</title><a href="/two">two</a>') : html("<title>Two</title>")));
		const resolve = async () => {
			n++;
			return n === 1 ? LOOPBACK : [{ address: "10.0.0.5", family: 4 }];
		};
		const r = await scanSite(`http://pinned.test:${server.port}/`, { ...LOCAL, resolve });
		if (!r.ok) throw new Error(r.error);
		expect(r.pages.map((p) => p.title)).toEqual(["Home"]);
		expect(n).toBeGreaterThan(1);
		expect(hits).toEqual(["/"]);
	});

	test("scanSite refuses a redirect to a name that resolves to a blocked address", async () => {
		start(() => new Response(null, { status: 302, headers: { location: `http://evil.test:${server.port}/` } }));
		const dns = answer({ "pinned.test": LOOPBACK, "evil.test": [{ address: "10.0.0.5", family: 4 }] });
		const r = await scanSite(`http://pinned.test:${server.port}/`, { ...LOCAL, resolve: dns.resolve });
		expect(r).toEqual({ ok: false, error: "That address could not be scanned. Check the spelling; it may not be a public website." });
		expect(hits).toEqual(["/"]);
	});

	test("scanSite returns an error result when a name does not resolve", async () => {
		start(() => html("<title>x</title>"));
		const dns = answer({});
		const r = await scanSite(`http://nothing.test:${server.port}/`, { ...LOCAL, resolve: dns.resolve });
		expect(r.ok).toBe(false);
		expect(hits).toEqual([]);
	});

	test("scanSite keeps the port rule: other ports are refused unless the address is loopback and loopback is allowed", async () => {
		start(() => html("<title>x</title>"));
		const dns = answer({ "pub.test": [{ address: "93.184.216.34", family: 4 }], "pinned.test": LOOPBACK });
		expect(await scanSite("http://pub.test:8080/", { ...LOCAL, resolve: dns.resolve })).toEqual({ ok: false, error: "Only the standard web ports 80 and 443 can be scanned." });
		expect((await scanSite(`http://pinned.test:${server.port}/`, { resolve: dns.resolve })).ok).toBe(false);
		expect((await scanSite(`http://pinned.test:${server.port}/`, { ...LOCAL, resolve: dns.resolve })).ok).toBe(true);
	});

	test("scanSite over https connects to the checked address and checks the certificate against the original name", async () => {
		const key = fixtureText("test-key.pem");
		const cert = fixtureText("test-cert.pem");
		server = Bun.serve({
			port: 0,
			hostname: "127.0.0.1",
			tls: { key, cert },
			fetch: (req) => {
				hits.push(new URL(req.url).pathname);
				return html("<title>Secure</title>");
			},
		});
		const dns = answer({ "pinned.test": LOOPBACK, "wrong.test": LOOPBACK });
		const ok = await scanSite(`https://pinned.test:${server.port}/`, { ...LOCAL, resolve: dns.resolve, tlsCa: cert });
		if (!ok.ok) throw new Error(ok.error);
		expect(ok.pages[0].title).toBe("Secure");
		expect(ok.headers.https).toBe(true);
		expect(dns.calls).toEqual(["pinned.test"]);
		const before = hits.length;
		expect(await scanSite(`https://wrong.test:${server.port}/`, { ...LOCAL, resolve: dns.resolve, tlsCa: cert })).toEqual({ ok: false, error: "Could not reach that site." });
		expect(await scanSite(`https://pinned.test:${server.port}/`, { ...LOCAL, resolve: dns.resolve })).toEqual({ ok: false, error: "Could not reach that site." });
		expect(hits.length).toBe(before);
	});

	test("scanSite reads gzip bodies and stops a compression bomb at the byte cap", async () => {
		const small = Bun.gzipSync(new TextEncoder().encode("<title>Zipped</title><p>hello</p>"));
		start(() => new Response(small, { headers: { "content-type": "text/html", "content-encoding": "gzip" } }));
		const ok = await scanSite(base(), LOCAL);
		if (!ok.ok) throw new Error(ok.error);
		expect(ok.pages[0].title).toBe("Zipped");
		server.stop(true);
		const bomb = Bun.gzipSync(new TextEncoder().encode("<title>Bomb</title>" + "a".repeat(64 * 1024 * 1024)));
		start(() => new Response(bomb, { headers: { "content-type": "text/html", "content-encoding": "gzip" } }));
		const started = performance.now();
		const r = await scanSite(base(), { ...LOCAL, maxBytes: 5000 });
		if (!r.ok) throw new Error(r.error);
		expect(r.truncated.length).toBe(1);
		expect(performance.now() - started).toBeLessThan(2000);
		server.stop(true);
		start(() => new Response("x", { headers: { "content-type": "text/html", "content-encoding": "compress" } }));
		expect((await scanSite(base(), LOCAL)).ok).toBe(false);
	});
});

describe("O4 and O5", () => {
	test("a name that does not exist and a name that points to a private address get the same answer", async () => {
		start(() => html("<title>x</title>"));
		const none = await scanSite("http://nothing.test/", { resolve: async () => [] });
		const priv = await scanSite("http://internal.test/", { resolve: async () => [{ address: "10.1.2.3", family: 4 }] });
		const failing = await scanSite("http://broken.test/", {
			resolve: async () => {
				throw Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" });
			},
		});
		const literal = await scanSite("http://10.1.2.3/");
		expect(none.ok).toBe(false);
		expect(none).toEqual(priv);
		expect(none).toEqual(failing);
		expect(none).toEqual(literal);
		expect(hits).toEqual([]);
	});

	test("a page is decoded as windows-1252 or utf-8 only, whatever label the site gives", async () => {
		start((req) => {
			const p = new URL(req.url).pathname;
			const type = p === "/" ? "text/html; charset=windows-1252" : "text/html; charset=shift_jis";
			return new Response(Uint8Array.from([0x3c, 0x74, 0x69, 0x74, 0x6c, 0x65, 0x3e, 0x63, 0x61, 0x66, 0xe9, 0x3c, 0x2f, 0x74, 0x69, 0x74, 0x6c, 0x65, 0x3e, ...(p === "/" ? new TextEncoder().encode('<a href="/s">s</a>') : [])]), { headers: { "content-type": type } });
		});
		const r = await scanSite(base(), LOCAL);
		if (!r.ok) throw new Error(r.error);
		expect(r.pages[0].title).toBe("caf\u00e9");
		expect(r.pages[1].title).toBe("caf\ufffd");
	});
});
