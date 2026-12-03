import { describe, expect, test } from "bun:test";
import { api, apiUrl } from "./api";

describe("apiUrl", () => {
	test("root base keeps the route at the root", () => {
		expect(apiUrl("/", "event")).toBe("/event");
		expect(apiUrl(undefined, "scan")).toBe("/scan");
		expect(apiUrl("", "submit")).toBe("/submit");
	});
	test("a sub path base is prefixed, with or without the trailing slash", () => {
		expect(apiUrl("/interview/", "scan")).toBe("/interview/scan");
		expect(apiUrl("/interview", "scan")).toBe("/interview/scan");
	});
	test("a leading slash on the route does not double up", () => {
		expect(apiUrl("/interview/", "/event")).toBe("/interview/event");
		expect(apiUrl("/", "//event")).toBe("/event");
	});
	test("without a build base the helper falls back to the root", () => {
		expect(api("event")).toBe("/event");
	});
});
