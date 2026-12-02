export const readStore = (key: string): string | null => {
	try {
		return window.localStorage.getItem(key);
	} catch {
		return null;
	}
};

export const writeStore = (key: string, value: string): void => {
	try {
		window.localStorage.setItem(key, value);
	} catch {
		// blocked storage: the page keeps working in memory
	}
};

export const newSession = (): string => {
	try {
		return crypto.randomUUID();
	} catch {
		return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
	}
};
