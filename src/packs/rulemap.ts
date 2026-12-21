// For each pack, the rule ids a question feeds. Skipping a question, or hiding it by a condition, drops these rules and applies no default.
// weekly_tasks is not listed: it only switches rules on, and an omitted weekly_tasks already removes them. src/packs/rulemap.test.ts checks this table against the real packs.
const PACK_RULES: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
	restaurant: {
		price_pct: ["price_change"],
		discount_pct: ["discount"],
		never_allergen: ["allergen"],
		never_review_reply: ["review"],
		never_promise: ["never_promise"],
		never_text: ["never_text"],
		holiday_hours: ["holiday_hours"],
		refund_request: ["refund_request"],
		special_post: ["special_post"],
		supplier_price: ["supplier_price"],
		customer_photo: ["customer_photo"],
	},
	contractor: {
		discount_pct: ["discount"],
		quote_revision_pct: ["quote_revision"],
		never_price_change: ["price_range"],
		never_credentials: ["credentials"],
		never_text_customers: ["customer_contact"],
		never_share_photos: ["customer_privacy"],
		never_review_reply: ["review"],
		never_text: ["never_text"],
		gallery_photos: ["gallery_photos"],
		promo_banner: ["promo_banner"],
		after_hours_lead: ["after_hours_lead"],
		quote_revision_request: ["quote_revision_request"],
		warranty_claim: ["warranty_claim"],
		financing_change: ["financing_change"],
	},
	site: {
		price_pct: ["price_change"],
		never_legal: ["legal_text"],
		never_contact: ["forms_contact"],
		never_brand: ["brand_change"],
		never_text: ["never_text"],
		new_page: ["new_pages"],
		price_change: ["price_every"],
		banner: ["banner"],
	},
	software: {
		answers_to: ["escalation"],
		spend_limit: ["spend"],
		done_definition: ["done"],
		report_style: ["report_back"],
		never_destructive: ["destructive"],
		never_secrets_ci: ["secrets_ci"],
		never_customer_message: ["customer_message"],
		never_post_public: ["public_post"],
		never_shared_state: ["shared_state"],
		never_brand: ["brand_change"],
		never_review_reply: ["review"],
		never_text: ["never_text"],
		agent_blocked: ["agent_blocked"],
		agent_handoff: ["agent_handoff"],
		agent_idle: ["agent_idle"],
		dependency_update: ["dependency_update"],
	},
	agency: {
		discount_pct: ["discount"],
		quote_revision_pct: ["quote_revision"],
		never_publish: ["publish_signoff"],
		never_client_message: ["client_message"],
		never_scope_change: ["scope_change"],
		never_client_data: ["client_data"],
		never_portfolio: ["portfolio"],
		never_brand: ["brand_change"],
		never_review_reply: ["review"],
		never_text: ["never_text"],
		deliverable_ready: ["deliverable_ready"],
		invoice_ready: ["invoice_ready"],
		scope_request: ["scope_request"],
		payment_reminder: ["payment_reminder"],
	},
	shop: {
		refund_amount: ["refund_amount"],
		discount_pct: ["discount"],
		price_change_pct: ["price_change"],
		supplier_amount: ["supplier_spend"],
		never_coupons: ["coupon_codes"],
		never_cancel_shipped: ["cancel_shipped"],
		never_customer_data: ["customer_privacy"],
		never_review_reply: ["review"],
		never_text: ["never_text"],
		late_refund: ["late_refund"],
		sold_out: ["sold_out"],
		listing_edit: ["listing_edit"],
		supplier_reorder: ["supplier_reorder"],
		angry_customer: ["angry_customer"],
		chargeback_case: ["chargeback_case"],
	},
	bookkeeping: {
		payment_amount: ["payment_amount"],
		journal_amount: ["journal_amount"],
		never_filing_review: ["filing_review"],
		never_client_send: ["client_documents"],
		never_client_data: ["client_data"],
		never_access: ["account_access"],
		never_review_reply: ["review"],
		never_text: ["never_text"],
		deadline_extension: ["deadline_extension"],
		missing_documents: ["missing_documents"],
		payment_run: ["payment_run"],
		access_request: ["access_request"],
		client_question: ["client_question"],
	},
	property: {
		repair_limit: ["repair_limit"],
		never_vendor_change: ["vendor_change"],
		never_late_notice: ["late_notice"],
		never_deposit: ["deposit_deduction"],
		never_tenant_details: ["tenant_privacy"],
		never_review_reply: ["review"],
		never_text: ["never_text"],
		emergency_repair: ["emergency_repair"],
		entry_notice: ["entry_notice"],
		lease_renewal: ["lease_renewal"],
		listing_change: ["listing_change"],
		owner_statement: ["owner_statement"],
		owner_payout: ["owner_payout"],
	},
	appointments: {
		discount_pct: ["discount"],
		never_fee_waiver: ["fee_waiver"],
		never_deposit_refund: ["deposit_refund"],
		never_health_details: ["client_privacy"],
		never_text_clients: ["customer_contact"],
		never_review_reply: ["review"],
		never_text: ["never_text"],
		client_reschedule: ["client_reschedule"],
		calendar_block: ["calendar_block"],
		hours_change: ["hours_change"],
		package_change: ["package_change"],
		client_message: ["client_message"],
		waitlist_offer: ["waitlist_offer"],
	},
};

// The rule each shared question feeds. The two detail questions (a name, a contact) feed no rule of their own: skipping a detail removes the detail, not the rule.
const SHARED_RULES_OF: Readonly<Record<string, readonly string[]>> = {
	undo: ["undo_first"],
	rule_changes: ["rules_locked"],
	records: ["keep_record"],
	handoff: ["handoff_plan"],
};

// The rule each gap content question feeds (src/packs/gapcontent.ts), and the packs that carry it.
const CONTENT_RULES_OF: Readonly<Record<string, readonly string[]>> = {
	unsure: ["unsure_ask"],
	voice: ["voice_style"],
	terms: ["terms_wording"],
	never_user_data: ["user_data"],
	site_spend: ["site_spend"],
};

const CONTENT_PACKS: Readonly<Record<string, readonly string[]>> = {
	unsure: ["restaurant", "contractor", "agency", "shop", "property", "appointments"],
	voice: ["restaurant", "contractor", "shop", "bookkeeping", "property", "appointments"],
	terms: ["software", "agency", "shop", "bookkeeping", "appointments"],
	never_user_data: ["software"],
	site_spend: ["site"],
};

const contentRulesOf = (pack: string): Readonly<Record<string, readonly string[]>> =>
	Object.fromEntries(Object.entries(CONTENT_RULES_OF).filter(([q]) => CONTENT_PACKS[q].includes(pack)));

// A detail question that shapes a rule it does not own: skipping the detail drops the detail, not the rule.
// The words to avoid change the voice rule when the tone is blank; skipping the tone question drops the whole rule.
export const DETAILS_OF: Readonly<Record<string, readonly string[]>> = {
	voice_avoid: ["voice_style"],
};

// Every pack also carries the shared questions (src/packs/shared.ts), so their rules are added here once.
export const RULES_OF: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = Object.fromEntries(
	Object.entries(PACK_RULES).map(([pack, rules]) => [pack, { ...rules, ...SHARED_RULES_OF, ...contentRulesOf(pack) }]),
);

export const rulesOf = (packId: string, questionId: string): readonly string[] => RULES_OF[packId]?.[questionId] ?? [];
