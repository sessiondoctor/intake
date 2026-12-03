import type { Answers } from "../logic/types";

type Platform = "wordpress" | "shopify" | "wix" | "squarespace" | "static" | "unknown";

const PLATFORMS: readonly Platform[] = ["wordpress", "shopify", "wix", "squarespace", "static"];

const STEPS: Record<Platform, string[]> = {
	wordpress: [
		"WordPress: invite a separate user for the agent (Users, Add New) with a limited role such as Editor or Author. Do not use the Administrator role.",
		"Ask your host for a staging copy of the site so changes can be checked before they go live.",
		"Turn on revisions or keep backups so any change can be undone.",
	],
	shopify: [
		"Shopify: add a staff account for the agent (Settings, Users and permissions) with limited permissions: pages, products, and themes only. No billing, payments, or staff management.",
		"Duplicate the live theme so changes are made on a copy and published only after you approve.",
		"Keep a copy of the product export before any bulk price change.",
	],
	wix: [
		"Wix: send a collaborator invite from Roles and Permissions with a limited role (for example Content Manager). Do not give an admin role.",
		"Use the Wix site history so a change can be restored.",
		"Ask which parts of the site (pages, store, blog) the invite should reach, and keep it to those.",
	],
	squarespace: [
		"Squarespace: send a contributor invite (Settings, Permissions) with limited rights to pages or the blog. No billing or ownership rights.",
		"Use a draft or a page that is not published yet, so you can approve the change first.",
		"Keep a backup export of the content before large changes.",
	],
	static: [
		"Hand-built or static site: put the site in a git repository and add the agent as a collaborator through the host's own invite (GitHub, GitLab, or similar) with write access to a working branch only.",
		"Protect the main branch so changes arrive as a pull request that you approve.",
		"Use a preview or staging deployment so a change can be seen before it goes live.",
		"If the site is uploaded by hand to a host, ask the hosting provider for a limited account through their team or user invite feature.",
	],
	unknown: [
		"Find out where the site lives: the platform or hosting provider, and who controls the account.",
		"Look for the platform's own invite or team feature and create a limited role for the agent. Grant only the pages or sections that need changing.",
		"Ask for a staging copy or a draft area so changes can be checked before they go live.",
		"Keep a backup or version history so any change can be undone.",
	],
};

const ALWAYS = [
	"Access is always given through the platform's own invite or a limited role, so you can remove it at any time.",
	"Never share a password. Never send a login by email, chat, or on this tablet.",
	"Write down who granted access, when, and to what, and set a date to review it.",
];

// First platform in PLATFORMS that the scan hints at, if any.
export const platformOf = (stack: string[]): Platform | undefined => PLATFORMS.find((p) => stack.includes(p));

const pick = (stack: string[], answers: Answers): Platform => {
	const asked = answers.site_platform;
	if (typeof asked === "string" && (PLATFORMS as readonly string[]).includes(asked)) return asked as Platform;
	return platformOf(stack) ?? "unknown";
};

// Order of the hints decides nothing: the first platform in PLATFORMS that appears wins when several are found.
export const checklistFor = (stack: string[], answers: Answers): string[] => [...STEPS[pick(stack, answers)], ...ALWAYS];
