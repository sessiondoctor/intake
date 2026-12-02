import { contractor } from "./contractor";
import { restaurant } from "./restaurant";
import { site } from "./site";
import type { Pack } from "./types";

export const PACKS: Readonly<Record<string, Pack>> = { restaurant, contractor, site };

export const DEFAULT_PACK_ID = "restaurant";

export const isPackId = (v: unknown): v is string => typeof v === "string" && Object.hasOwn(PACKS, v);

export const selectPack = (search: string, buildDefault?: string): Pack => {
	const asked = new URLSearchParams(search).get("pack");
	if (isPackId(asked)) return PACKS[asked];
	return isPackId(buildDefault) ? PACKS[buildDefault] : PACKS[DEFAULT_PACK_ID];
};

export const storeKey = (pack: Pack): string => (pack.id === DEFAULT_PACK_ID ? "intake-v1" : `intake-v1-${pack.id}`);
