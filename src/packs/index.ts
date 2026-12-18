import { agency } from "./agency";
import { appointments } from "./appointments";
import { bookkeeping } from "./bookkeeping";
import { contractor } from "./contractor";
import { property } from "./property";
import { restaurant } from "./restaurant";
import { shop } from "./shop";
import { site } from "./site";
import { software } from "./software";
import type { Pack } from "./types";

export const PACKS: Readonly<Record<string, Pack>> = { restaurant, contractor, site, software, agency, shop, bookkeeping, property, appointments };

export const DEFAULT_PACK_ID = "restaurant";

export const isPackId = (v: unknown): v is string => typeof v === "string" && Object.hasOwn(PACKS, v);

export const selectPack = (search: string, buildDefault?: string): Pack => {
	const asked = new URLSearchParams(search).get("pack");
	if (isPackId(asked)) return PACKS[asked];
	return isPackId(buildDefault) ? PACKS[buildDefault] : PACKS[DEFAULT_PACK_ID];
};

export const storeKey = (pack: Pack): string => (pack.id === DEFAULT_PACK_ID ? "intake-v1" : `intake-v1-${pack.id}`);
