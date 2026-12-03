export const IDLE_LIMIT_MS = 120000;

// Idle for the whole limit (or more) means the tablet resets. A clock that went backwards never resets.
export const shouldReset = (lastActivityMs: number, nowMs: number, limitMs: number = IDLE_LIMIT_MS): boolean => nowMs - lastActivityMs >= limitMs;

// Removes every key. A storage that throws (blocked, full) does not stop the other keys from being tried.
export const resetAll = (storage: Pick<Storage, "removeItem">, keys: string[]): void => {
	for (const key of keys) {
		try {
			storage.removeItem(key);
		} catch {
			// blocked storage: nothing was stored there that we could clear
		}
	}
};
