import { kioskMode } from "../kiosk";
import { isPackId } from "./index";

// Owner-approved plain-language choices, in display order. Each id is a pack in PACKS (tested).
export const PICKER_CHOICES: readonly { id: string; label: string }[] = [
	{ id: "restaurant", label: "Food and drink (restaurant, cafe, bakery)" },
	{ id: "contractor", label: "Trades and contracting (decks, fences, roofing, renovation, landscaping)" },
	{ id: "site", label: "Your website, set up so an agent can help" },
	{ id: "software", label: "A software or product team" },
	{ id: "agency", label: "An agency or freelancer doing client work" },
	{ id: "shop", label: "An online shop" },
	{ id: "bookkeeping", label: "Bookkeeping or accounting" },
	{ id: "property", label: "Property and rentals" },
	{ id: "appointments", label: "Appointments (clinic, salon, studio)" },
];

export const NOT_SURE_LABEL = "Not sure";

export const NOT_SURE_NOTE = "Pick the closest one. You can change it later, and nothing is saved until you answer.";

export const PICKER_HEADING = "What kind of business is this?";

// The picker shows only when the link names no valid pack, the build sets no default pack and the page is not a kiosk.
export const needsPicker = (search: string, buildDefault: string | undefined, kiosk: boolean): boolean => !kiosk && !isPackId(buildDefault) && !isPackId(new URLSearchParams(search).get("pack"));

// Same rule from the raw address text, for the page.
export const pickerFor = (search: string, buildDefault?: string): boolean => needsPicker(search, buildDefault, kioskMode(search));

// Where "Choose again" goes: the picker only exists when no build default is set and the page is not a kiosk. Otherwise there is no link.
export const chooseAgainHref = (search: string, buildDefault: string | undefined, gapIds: readonly string[]): string | undefined => {
	if (kioskMode(search) || isPackId(buildDefault)) return undefined;
	return gapIds.length > 0 ? `?gaps=${gapIds.join(",")}` : "?";
};
