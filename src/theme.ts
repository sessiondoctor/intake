// The theme choice: System (nothing stored, no data-theme), Light or Dark. Same key and meaning as the SessionDoctor website,
// so the choice carries between the site and the interview. It stays in this browser (localStorage); it is not sent anywhere.
export const KEY = "sd-theme";
export const CHOICES = ["system", "light", "dark"] as const;
export type Choice = (typeof CHOICES)[number];

// Pure: a stored value to a choice; nothing or anything unknown is System.
export const choiceFor = (stored: string | null | undefined): Choice => (stored === "light" || stored === "dark" ? stored : "system");

// Pure: the data-theme value (and the stored value) for a choice; null for System, meaning no attribute and nothing stored.
export const attributeFor = (choice: Choice): string | null => (choice === "system" ? null : choice);

export const readChoice = (): Choice => {
	try {
		return choiceFor(window.localStorage.getItem(KEY));
	} catch {
		return "system";
	}
};

const store = (choice: Choice): void => {
	try {
		const value = attributeFor(choice);
		if (value === null) window.localStorage.removeItem(KEY);
		else window.localStorage.setItem(KEY, value);
	} catch {
		// Private mode or storage off: the choice lasts until the page closes.
	}
};

export const showChoice = (choice: Choice): void => {
	const value = attributeFor(choice);
	if (value === null) document.documentElement.removeAttribute("data-theme");
	else document.documentElement.setAttribute("data-theme", value);
};

export const applyChoice = (choice: Choice): void => {
	store(choice);
	showChoice(choice);
};
