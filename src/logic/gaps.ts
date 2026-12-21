import { GAP_IDS, GAP_LABELS, questionsForGap } from "../packs/gapmap";
import type { Question } from "./types";

// Owner-approved wording. Shown above the questions when the link carried gap ids.
export const GAP_BANNER = "You came from the doctor. These questions cover the gaps it found.";

const MAX_RAW = 2000;

// The gap ids in a page address (the text after "?"). Unknown ids, repeats and junk are dropped; the order of first sight stays; at most one of each known id, so ten at most.
// Pure and in memory only: the result is never saved and never sent.
export const parseGaps = (search: unknown): string[] => {
	if (typeof search !== "string") return [];
	let values: string[];
	try {
		values = new URLSearchParams(search.slice(0, MAX_RAW)).getAll("gaps");
	} catch {
		return [];
	}
	const seen = new Set<string>();
	for (const id of values.flatMap((v) => v.split(","))) {
		const t = id.trim();
		if (GAP_IDS.includes(t)) seen.add(t);
	}
	return [...seen].slice(0, GAP_IDS.length);
};

// Gaps with no question in this pack.
export const missingGaps = (packId: string, gaps: readonly string[]): string[] => gaps.filter((g) => questionsForGap(packId, g).length === 0);

// The same questions, with the ones that cover the gaps first (in gap order, then map order). None is removed, none is changed.
export const orderForGaps = (questions: readonly Question[], packId: string, gaps: readonly string[]): Question[] => {
	const byId = new Map(questions.map((q) => [q.id, q]));
	const ids = [...new Set(gaps.flatMap((g) => questionsForGap(packId, g)))];
	const front = ids.map((id) => byId.get(id)).filter((q): q is Question => q !== undefined && q.showIf === undefined);
	const first = new Set(front);
	return [...front, ...questions.filter((q) => !first.has(q))];
};

// Saved progress counts steps in the pack's own order. The page may show another order, so steps are translated and the saved shape never learns about the gaps.
export const toViewStep = (ordered: readonly Question[], original: readonly Question[], step: number): number => Math.max(0, ordered.findIndex((q) => q.id === original[step]?.id));

export const fromViewStep = (ordered: readonly Question[], original: readonly Question[], step: number): number => Math.max(0, original.findIndex((q) => q.id === ordered[step]?.id));

// A fresh start (nothing answered or skipped) begins at the first question of the shown order.
export const startStep = (ordered: readonly Question[], original: readonly Question[], fresh: boolean, saved: number): number => (fresh ? fromViewStep(ordered, original, 0) : saved);

export const missingLine = (missing: readonly string[]): string | undefined =>
	missing.length === 0 ? undefined : `This pack has no question yet for: ${missing.map((g) => GAP_LABELS[g] ?? g).join("; ")}.`;

// Address of a pack choice that keeps the gap ids (known ids only).
export const packHref = (packId: string, gaps: readonly string[]): string => `?pack=${packId}${gaps.length > 0 ? `&gaps=${gaps.join(",")}` : ""}`;
