import { describe, expect, test } from "bun:test";
import { normalizeSite } from "./site";

describe("normalizeSite", () => {
	test("reduces an address to a lowercase host and an https origin", () => {
		for (const raw of ["Example.COM", "example.com", "https://example.com/menu?a=1#x", "http://EXAMPLE.com./", "  https://example.com  ", "https://example.com:443/"]) {
			const r = normalizeSite(raw);
			expect([raw, r.ok && r.site]).toEqual([raw, "example.com"]);
		}
		expect(normalizeSite("example.com")).toEqual({ ok: true, site: "example.com", origin: "https://example.com" });
		expect(normalizeSite("http://example.com/x")).toEqual({ ok: true, site: "example.com", origin: "http://example.com" });
	});
	test("keeps www as part of the name", () => {
		expect(normalizeSite("www.example.com")).toMatchObject({ ok: true, site: "www.example.com" });
	});
	test("rejects addresses, private names, ports, schemes, credentials and junk", () => {
		const bad = ["", "   ", "10.0.0.1", "http://169.254.169.254/", "8.8.8.8", "http://8.8.8.8/", "http://2130706433/", "[::1]", "http://[2606:4700::1111]/", "localhost", "http://foo.localhost/", "intranet", "example.com:8080", "https://example.com:80/", "ftp://example.com/", "file:///etc/passwd", "javascript:alert(1)", "https://user:pw@example.com/", "mailto:a@example.com", "x".repeat(3000), "not a url"];
		for (const raw of bad) expect([raw, normalizeSite(raw).ok]).toEqual([raw, false]);
		for (const raw of [undefined, null, 5, {}, []]) expect(normalizeSite(raw).ok).toBe(false);
	});
	test("a refusal never says which rule fired for a private name", () => {
		const a = normalizeSite("10.0.0.1");
		const b = normalizeSite("intranet");
		expect(a).toEqual(b);
	});
	test("loopback and its port are kept only when the test option allows them", () => {
		expect(normalizeSite("http://127.0.0.1:4321/x", true)).toEqual({ ok: true, site: "127.0.0.1:4321", origin: "http://127.0.0.1:4321" });
		expect(normalizeSite("http://localhost:4321/", true)).toMatchObject({ ok: true, site: "localhost:4321" });
		expect(normalizeSite("http://127.0.0.1:4321/").ok).toBe(false);
		expect(normalizeSite("http://10.0.0.1/", true).ok).toBe(false);
	});
});
