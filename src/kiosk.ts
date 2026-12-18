export const IDLE_LIMIT_MS = 120000;

// Idle for the whole limit (or more) means the tablet resets. A clock that went backwards never resets.
export const shouldReset = (lastActivityMs: number, nowMs: number, limitMs: number = IDLE_LIMIT_MS): boolean => nowMs - lastActivityMs >= limitMs;

// Kiosk mode is opt-in: only the url flag ?kiosk=1 turns it on. Nothing is stored, so a plain visit is never a kiosk.
export const kioskMode = (search: string): boolean => new URLSearchParams(search).get("kiosk") === "1";

// The idle timer and the Next customer button apply only in kiosk mode, and then everywhere except an empty landing
// screen: saved answers or scan results left behind on a shared tablet must not wait there for the next owner.
export const resetApplies = (kiosk: boolean, stage: string, hasSavedAnswers: boolean, hasScanState: boolean): boolean => kiosk && (stage !== "landing" || hasSavedAnswers || hasScanState);

// Every key this app may have stored on the tablet: all packs' answers and scan results (intake-v1...) and the own-session flag.
export const keysToClear = (storedKeys: string[]): string[] => storedKeys.filter((k) => k.startsWith("intake-v1") || k === "own");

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
