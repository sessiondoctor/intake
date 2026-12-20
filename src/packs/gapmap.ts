// The ten gap ids the doctor can put in an interview link (?gaps=a,b). Owned by the doctor's rule table; this is the interview side.
export const GAP_IDS: readonly string[] = ["approvals", "spend_limits", "escalation", "records", "undo", "voice_brand", "legal_text", "customer_data", "rule_changes", "handoff"];

// Plain words for the line that says a pack has no question for a gap.
export const GAP_LABELS: Readonly<Record<string, string>> = {
	approvals: "asking a person before outbound or irreversible actions",
	spend_limits: "limits on money moved, refunds or discounts",
	escalation: "knowing when to stop and who to ask",
	records: "a log of what the agent did",
	undo: "a way to reverse a mistake",
	voice_brand: "tone, brand and words to avoid",
	legal_text: "claims, warranties and disclosures",
	customer_data: "what customer data the agent may touch or keep",
	rule_changes: "who may change these rules",
	handoff: "what happens when the agent is stuck or the owner is away",
};

// For each pack, the question ids that cover a gap. A gap that is missing here has no question in that pack yet: the interview says so and asks nothing extra.
// Conditional questions (showIf) are left out on purpose: they only reorder safely when the question they depend on stays first. src/packs/gapmap.test.ts checks this table against the real packs.
const PACK_GAPS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
	restaurant: {
		approvals: ["never_allergen", "never_promise"],
		spend_limits: ["discount_pct", "refund_request"],
		legal_text: ["never_promise"],
		customer_data: ["customer_photo"],
	},
	contractor: {
		approvals: ["never_price_change", "never_credentials"],
		spend_limits: ["discount_pct", "quote_revision_pct"],
		legal_text: ["never_credentials"],
		customer_data: ["never_text_customers", "never_share_photos"],
	},
	site: {
		approvals: ["never_legal", "never_contact", "never_brand", "approver"],
		escalation: ["approver"],
		voice_brand: ["never_brand"],
		legal_text: ["never_legal"],
		customer_data: ["never_contact"],
	},
	software: {
		approvals: ["never_destructive", "never_secrets_ci", "never_customer_message", "never_post_public", "never_shared_state"],
		spend_limits: ["spend_limit"],
		escalation: ["answers_to", "agent_blocked"],
		records: ["report_style"],
		voice_brand: ["never_brand"],
		handoff: ["agent_blocked", "agent_handoff"],
	},
	agency: {
		approvals: ["never_publish", "never_client_message", "never_scope_change"],
		spend_limits: ["discount_pct", "quote_revision_pct"],
		voice_brand: ["never_brand"],
		customer_data: ["never_client_data"],
	},
	shop: {
		approvals: ["never_coupons", "never_cancel_shipped"],
		spend_limits: ["refund_amount", "discount_pct", "supplier_amount"],
		customer_data: ["never_customer_data"],
	},
	bookkeeping: {
		approvals: ["never_filing_review", "never_client_send", "never_client_data", "never_access"],
		spend_limits: ["payment_amount", "journal_amount"],
		escalation: ["reviewer"],
		customer_data: ["never_client_data", "never_access"],
	},
	property: {
		approvals: ["never_vendor_change", "never_late_notice", "never_deposit"],
		spend_limits: ["repair_limit"],
		legal_text: ["never_late_notice", "entry_notice"],
		customer_data: ["never_tenant_details"],
	},
	appointments: {
		approvals: ["never_fee_waiver", "never_deposit_refund"],
		spend_limits: ["discount_pct"],
		customer_data: ["never_health_details", "never_text_clients"],
	},
};

// The shared questions that cover a gap in every pack (src/packs/shared.ts). A detail question stays next to its choice when the gap pulls them to the front.
const SHARED_GAPS_OF: Readonly<Record<string, readonly string[]>> = {
	undo: ["undo"],
	rule_changes: ["rule_changes", "rule_changes_name"],
	records: ["records"],
	handoff: ["handoff", "handoff_contact"],
};

// The gap content questions (src/packs/gapcontent.ts): the gap each covers, the questions (a detail stays next to its choice), and the packs that carry it.
const CONTENT_GAPS: readonly { gap: string; ids: readonly string[]; packs: readonly string[] }[] = [
	{ gap: "escalation", ids: ["unsure", "unsure_name"], packs: ["restaurant", "contractor", "agency", "shop", "property", "appointments"] },
	{ gap: "voice_brand", ids: ["voice", "voice_avoid"], packs: ["restaurant", "contractor", "shop", "bookkeeping", "property", "appointments"] },
	{ gap: "legal_text", ids: ["terms"], packs: ["software", "agency", "shop", "bookkeeping", "appointments"] },
	{ gap: "customer_data", ids: ["never_user_data"], packs: ["software"] },
	{ gap: "spend_limits", ids: ["site_spend", "site_spend_amount"], packs: ["site"] },
];

const contentGapsOf = (pack: string, gap: string): readonly string[] => CONTENT_GAPS.filter((c) => c.gap === gap && c.packs.includes(pack)).flatMap((c) => c.ids);

// Every pack also covers undo, rule_changes, records and handoff with the shared questions (src/packs/shared.ts); a pack's own questions for the same gap follow them.
// The gap content questions come after the pack's own questions for the same gap.
export const GAPS_OF: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = Object.fromEntries(
	Object.entries(PACK_GAPS).map(([pack, gaps]) => {
		const withContent = Object.fromEntries(GAP_IDS.map((gap) => [gap, [...(gaps[gap] ?? []), ...contentGapsOf(pack, gap)]]).filter(([, ids]) => ids.length > 0));
		return [pack, { ...withContent, ...Object.fromEntries(Object.entries(SHARED_GAPS_OF).map(([gap, ids]) => [gap, [...ids, ...(withContent[gap] ?? [])]])) }];
	}),
);

export const questionsForGap = (packId: string, gapId: string): readonly string[] => (Object.hasOwn(GAPS_OF, packId) ? GAPS_OF[packId][gapId] : undefined) ?? [];
