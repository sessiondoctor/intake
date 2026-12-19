type Rule = { allow: boolean; pattern: string };

const MAX_RULES = 1000;
const MAX_PATTERN = 200;

const matches = (pattern: string, path: string): boolean => {
	const anchored = pattern.endsWith("$");
	const parts = (anchored ? pattern.slice(0, -1) : pattern).split("*");
	const first = parts[0];
	if (!path.startsWith(first)) return false;
	if (parts.length === 1) return !anchored || path === first;
	let at = first.length;
	for (let i = 1; i < parts.length; i++) {
		const last = i === parts.length - 1;
		if (last && anchored) return path.length - parts[i].length >= at && path.endsWith(parts[i]);
		const found = path.indexOf(parts[i], at);
		if (found < 0) return false;
		at = found + parts[i].length;
	}
	return true;
};

const parseGroups = (text: string): { agents: string[]; rules: Rule[] }[] => {
	const groups: { agents: string[]; rules: Rule[] }[] = [];
	let open = false;
	for (const raw of text.split(/\r\n|\r|\n/)) {
		const line = raw.replace(/#.*$/, "").trim();
		const colon = line.indexOf(":");
		if (colon < 0) continue;
		const field = line.slice(0, colon).trim().toLowerCase();
		const value = line.slice(colon + 1).trim();
		if (field === "user-agent") {
			if (!open) groups.push({ agents: [], rules: [] });
			groups[groups.length - 1].agents.push(value.toLowerCase());
			open = true;
		} else if ((field === "allow" || field === "disallow") && groups.length > 0) {
			open = false;
			const group = groups[groups.length - 1];
			if (value !== "" && value.length <= MAX_PATTERN && group.rules.length < MAX_RULES) group.rules.push({ allow: field === "allow", pattern: value });
		}
	}
	return groups;
};

export const parseRobots = (text: string, agent: string): ((path: string) => boolean) => {
	const product = agent.split("/")[0].toLowerCase();
	const groups = parseGroups(text);
	const specific = groups.filter((g) => g.agents.some((a) => a !== "*" && a !== "" && product.includes(a)));
	const chosen = specific.length > 0 ? specific : groups.filter((g) => g.agents.includes("*"));
	const rules = chosen.flatMap((g) => g.rules);
	return (path) => {
		let best: Rule | undefined;
		for (const r of rules) {
			if (!matches(r.pattern, path)) continue;
			if (!best || r.pattern.length > best.pattern.length || (r.pattern.length === best.pattern.length && r.allow)) best = r;
		}
		return best ? best.allow : true;
	};
};

// Which group of robots.txt speaks for this agent: its own, the * group, or none (the file is silent about it).
export const robotsCoverage = (text: string, agent: string): "own" | "wildcard" | "none" => {
	const product = agent.split("/")[0].toLowerCase();
	const groups = parseGroups(text);
	if (groups.some((g) => g.agents.some((a) => a !== "*" && a !== "" && product.includes(a)))) return "own";
	return groups.some((g) => g.agents.includes("*")) ? "wildcard" : "none";
};
