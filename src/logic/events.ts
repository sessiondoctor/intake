export const EVENT_TYPES = ["started", "completed", "rule_confirmed", "rule_adjusted", "rule_discarded", "email_given", "call_clicked"] as const;

export type EventType = (typeof EVENT_TYPES)[number];
export type FunnelEvent = { type: EventType; at: number; session: string; pack?: string };

export const isEventType = (v: unknown): v is EventType => typeof v === "string" && (EVENT_TYPES as readonly string[]).includes(v);

export const createEvent = (type: EventType, session: string, now: number = Date.now(), pack?: string): FunnelEvent => ({ type, at: now, session, pack });

export const shouldSend = (own: boolean): boolean => !own;

export const isOwnSession = (search: string, stored: string | null): boolean => stored === "1" || new URLSearchParams(search).get("own") === "1";

// Plain addresses only: no quotes, no leading = + - @ (spreadsheet formula starts), labels of 1 to 63 characters, a top level of 2 or more letters.
const LABEL = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?";
export const EMAIL_PATTERN = new RegExp(`^[A-Za-z0-9][A-Za-z0-9._%+-]{0,63}@(?:${LABEL}\\.)+[A-Za-z]{2,63}$`);

export const isValidEmail = (v: unknown): v is string => typeof v === "string" && v.length <= 254 && EMAIL_PATTERN.test(v.trim());
