import { QUESTIONS } from "./questions";
import type { Answers } from "./types";

export const MAX_TEXT = 500;

export type Profile = { name: string; kind: string; weekly: string[]; neverList: string[]; summary: string };

export const truncate = (s: string, max = MAX_TEXT): string => (s.length > max ? s.slice(0, max) : s);

export const text = (a: Answers, id: string): string => {
	const v = a[id];
	return truncate((Array.isArray(v) ? v.join(", ") : (v ?? "")).trim());
};

const list = (a: Answers, id: string): string[] => {
	const v = a[id];
	return Array.isArray(v) ? v : [];
};

const labelFor = (questionId: string, value: string): string =>
	QUESTIONS.find((q) => q.id === questionId)?.options?.find((o) => o.value === value)?.label ?? value;

const neverList = (a: Answers): string[] =>
	[
		a.never_allergen === "no" ? "Never change allergen information without text you have approved." : "",
		a.never_promise === "no" ? "Never publish health claims or delivery promises without approval." : "",
		a.never_review_reply === "never" ? "Never reply to bad reviews." : "",
		text(a, "never_text"),
	].filter((s) => s !== "");

export const buildProfile = (a: Answers): Profile => {
	const name = text(a, "business_name") || "Your business";
	const kind = text(a, "kind") || "food business";
	const weekly = list(a, "weekly_tasks").map((v) => labelFor("weekly_tasks", v));
	const parts = [
		`${name} is a ${kind}.`,
		text(a, "team_size") ? `Team: ${text(a, "team_size")}.` : "",
		text(a, "open_days") ? `Open ${text(a, "open_days")}.` : "",
		text(a, "customers") ? `Regular customers: ${text(a, "customers")}` : "",
		weekly.length > 0 ? `Weekly tasks: ${weekly.join(", ").toLowerCase()}.` : "",
	];
	return { name, kind, weekly, neverList: neverList(a), summary: parts.filter((s) => s !== "").join(" ") };
};
