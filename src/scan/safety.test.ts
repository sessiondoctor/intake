import { describe, expect, test } from "bun:test";
import { BlockedAddressError, assertResolvedSafe, checkUrl, isBlockedAddress, portAllowed, resolveSafe } from "./safety";

describe("isBlockedAddress", () => {
	test("isBlockedAddress covers every blocked range", () => {
		const blocked = [
			"127.0.0.1",
			"127.255.255.254",
			"10.0.0.1",
			"172.16.0.1",
			"172.31.255.255",
			"192.168.1.1",
			"169.254.169.254",
			"169.254.0.1",
			"100.64.0.1",
			"100.127.255.255",
			"0.0.0.0",
			"0.1.2.3",
			"224.0.0.1",
			"239.255.255.255",
			"255.255.255.255",
			"::1",
			"::",
			"fd00::1",
			"fc00::1",
			"fe80::1",
			"febf::1",
			"ff02::1",
			"::ffff:127.0.0.1",
			"::ffff:7f00:1",
			"::ffff:10.0.0.1",
			"::ffff:169.254.169.254",
			"0:0:0:0:0:ffff:192.168.0.1",
			"64:ff9b::7f00:1",
			"2002:7f00:1::",
			"fe80::1%eth0",
			"64:ff9b:1::7f00:1",
			"64:ff9b:1:ffff::1",
			"::ffff:0:127.0.0.1",
			"::ffff:0:7f00:1",
			"::ffff:0:a00:1",
			"2001::1",
			"2001:0:4136:e378:8000:63bf:3fff:fdd2",
			"2001:db8::1",
			"192.0.2.1",
			"198.51.100.7",
			"203.0.113.9",
			"168.63.129.16",
		];
		for (const ip of blocked) expect([ip, isBlockedAddress(ip)]).toEqual([ip, true]);
	});

	test("isBlockedAddress allows public addresses", () => {
		const open = ["168.63.129.17", "192.0.3.1", "198.51.101.1", "203.0.114.1", "2001:4860:4860::8888", "::ffff:0:93.184.216.34", "64:ff9b::5db8:d822", "93.184.216.34", "8.8.8.8", "172.15.255.255", "172.32.0.1", "100.63.255.255", "100.128.0.1", "2606:2800:220:1:248:1893:25c8:1946", "::ffff:93.184.216.34"];
		for (const ip of open) expect([ip, isBlockedAddress(ip)]).toEqual([ip, false]);
	});

	test("isBlockedAddress refuses text that is not an address (fail safe)", () => {
		for (const bad of ["", "example.com", "1.2.3", "1.2.3.4.5", "256.1.1.1", "010.0.0.1", "1::2::3", "gggg::1", "1:2:3:4:5:6:7:8:9"]) expect([bad, isBlockedAddress(bad)]).toEqual([bad, true]);
	});
});

describe("checkUrl", () => {
	const refused = (raw: string, allowLoopback = false) => {
		const r = checkUrl(raw, allowLoopback);
		return r.ok ? `accepted ${r.url.href}` : "refused";
	};

	test("checkUrl refuses alternate encodings of loopback", () => {
		for (const raw of [
			"http://2130706433/",
			"http://0x7f.1/",
			"http://127.1/",
			"http://0177.0.0.1/",
			"http://0x7f000001/",
			"http://[::ffff:127.0.0.1]/",
			"http://[::1]/",
			"http://localhost./",
			"http://localhost/",
			"http://LOCALHOST/",
			"http://foo.localhost/",
			"http://127.0.0.1/",
		])
			expect([raw, refused(raw)]).toEqual([raw, "refused"]);
	});

	test("checkUrl refuses private, link-local, and metadata literals", () => {
		for (const raw of ["http://10.0.0.1/", "http://192.168.0.10/", "http://169.254.169.254/latest/meta-data/", "http://100.64.0.1/", "http://0.0.0.0/", "http://[fd00::1]/", "http://[fe80::1]/", "http://3232235777/"])
			expect([raw, refused(raw)]).toEqual([raw, "refused"]);
	});

	test("checkUrl refuses credentials in the URL", () => {
		for (const raw of ["http://user:pw@example.com/", "https://user@example.com/", "https://:pw@example.com/"]) expect([raw, refused(raw)]).toEqual([raw, "refused"]);
	});

	test("checkUrl refuses schemes other than http and https", () => {
		for (const raw of ["file:///etc/passwd", "ftp://example.com/", "javascript:alert(1)", "data:text/html,hi", "gopher://example.com/", "ws://example.com/"]) expect([raw, refused(raw)]).toEqual([raw, "refused"]);
	});

	test("checkUrl refuses ports other than 80 and 443", () => {
		for (const raw of ["http://example.com:8080/", "https://example.com:22/", "http://example.com:3000/"]) expect([raw, refused(raw)]).toEqual([raw, "refused"]);
	});

	test("checkUrl refuses empty, garbage, and oversized input", () => {
		for (const raw of ["", "   ", "not a url", "http://", "http://" + "a".repeat(3000) + ".com/"]) expect([raw.slice(0, 20), refused(raw)]).toEqual([raw.slice(0, 20), "refused"]);
		expect(checkUrl(undefined as unknown as string).ok).toBe(false);
	});

	test("checkUrl accepts https://example.com/ and http://example.com:80/", () => {
		const a = checkUrl("https://example.com/");
		expect(a.ok && a.url.href).toBe("https://example.com/");
		const b = checkUrl("http://example.com:80/");
		expect(b.ok && b.url.hostname).toBe("example.com");
		const c = checkUrl("https://example.com:443/x?y=1");
		expect(c.ok).toBe(true);
		const d = checkUrl("  https://Example.com/  ");
		expect(d.ok && d.url.hostname).toBe("example.com");
		expect(refused("http://93.184.216.34/")).toBe("accepted http://93.184.216.34/");
		expect(refused("https://[2606:2800:220:1:248:1893:25c8:1946]/")).toContain("accepted");
	});

	test("checkUrl allows loopback and its ports only when loopback is allowed, and never other private addresses", () => {
		expect(refused("http://127.0.0.1:4555/", true)).toContain("accepted");
		expect(refused("http://localhost:4555/", true)).toContain("accepted");
		expect(refused("http://[::1]:4555/", true)).toContain("accepted");
		expect(refused("http://127.0.0.1:4555/")).toBe("refused");
		expect(refused("http://10.0.0.1/", true)).toBe("refused");
		expect(refused("http://169.254.169.254/", true)).toBe("refused");
		expect(refused("http://example.com:4555/", true)).toBe("refused");
		expect(refused("http://user:pw@127.0.0.1:4555/", true)).toBe("refused");
		expect(refused("file:///etc/passwd", true)).toBe("refused");
	});
});

describe("assertResolvedSafe", () => {
	test("assertResolvedSafe refuses localhost unless allowLoopback", async () => {
		await expect(assertResolvedSafe("localhost", false)).rejects.toBeInstanceOf(BlockedAddressError);
		await expect(assertResolvedSafe("localhost", true)).resolves.toBeUndefined();
	});

	test("assertResolvedSafe refuses IP literals that are blocked", async () => {
		await expect(assertResolvedSafe("127.0.0.1", false)).rejects.toThrow();
		await expect(assertResolvedSafe("10.0.0.1", true)).rejects.toThrow();
		await expect(assertResolvedSafe("169.254.169.254", true)).rejects.toThrow();
		await expect(assertResolvedSafe("127.0.0.1", true)).resolves.toBeUndefined();
	});

	test("assertResolvedSafe allows a public literal and refuses a name that does not resolve", async () => {
		await expect(assertResolvedSafe("93.184.216.34", false)).resolves.toBeUndefined();
		await expect(assertResolvedSafe("no-such-host.invalid", false)).rejects.toThrow();
	});
});

describe("resolveSafe and portAllowed", () => {
	const answer = (...addresses: string[]) => async () => addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));

	test("resolveSafe returns the first address after checking every one", async () => {
		expect(await resolveSafe("a.test", false, answer("93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946"))).toEqual({ address: "93.184.216.34", family: 4 });
		await expect(resolveSafe("a.test", false, answer("93.184.216.34", "127.0.0.1"))).rejects.toBeInstanceOf(BlockedAddressError);
		await expect(resolveSafe("a.test", true, answer("127.0.0.1", "10.0.0.1"))).rejects.toBeInstanceOf(BlockedAddressError);
		await expect(resolveSafe("a.test", true, answer("127.0.0.1"))).resolves.toEqual({ address: "127.0.0.1", family: 4 });
		await expect(resolveSafe("a.test", false, answer())).rejects.toThrow();
	});

	test("portAllowed allows 80 and 443, and other ports only for loopback when loopback is allowed", () => {
		expect(portAllowed(new URL("http://a.test/"), "93.184.216.34", false)).toBe(true);
		expect(portAllowed(new URL("https://a.test:443/"), "93.184.216.34", false)).toBe(true);
		expect(portAllowed(new URL("http://a.test:8080/"), "93.184.216.34", false)).toBe(false);
		expect(portAllowed(new URL("http://a.test:8080/"), "93.184.216.34", true)).toBe(false);
		expect(portAllowed(new URL("http://a.test:8080/"), "127.0.0.1", true)).toBe(true);
		expect(portAllowed(new URL("http://a.test:8080/"), "127.0.0.1", false)).toBe(false);
	});
});
