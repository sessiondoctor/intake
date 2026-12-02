export const EVENT_TYPES = ["started", "completed", "rule_confirmed", "rule_adjusted", "rule_discarded", "email_given", "call_clicked"] as const;

export type EventType = (typeof EVENT_TYPES)[number];
export type FunnelEvent = { type: EventType; at: number; session: string; pack?: string };

export const isEventType = (v: unknown): v is EventType => typeof v === "string" && (EVENT_TYPES as readonly string[]).includes(v);

export const createEvent = (type: EventType, session: string, now: number = Date.now(), pack?: string): FunnelEvent => ({ type, at: now, session, pack });

export const shouldSend = (own: boolean): boolean => !own;

export const isOwnSession = (search: string, stored: string | null): boolean => stored === "1" || new URLSearchParams(search).get("own") === "1";

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const isValidEmail = (v: unknown): v is string => typeof v === "string" && v.length <= 254 && EMAIL_PATTERN.test(v.trim());
