export const PRODUCT_NAME = "Honest Receipt";

export const EARLY_ACCESS = `${PRODUCT_NAME} early access. Today you get a business profile and a list of proposed rules. Managed setup is a waitlist.`;

// Bump the version whenever the consent wording changes: it is stored with each submission.
export const CONSENT_VERSION = "2026-12-04-v3";

export const consentText = (contact: string | undefined): string =>
	`I agree that ${PRODUCT_NAME} may store my email address and my answers and rules from this session so it can contact me about the managed setup waitlist. ` +
	(contact ? `To ask for deletion, write to ${contact}.` : "To ask for deletion, write to the contact address (PLACEHOLDER: not set yet).");
