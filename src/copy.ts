export const EARLY_ACCESS = "Early access. Today you get a business profile and a list of proposed rules. Managed setup is a waitlist.";

// Bump the version whenever the consent wording changes: it is stored with each submission.
export const CONSENT_VERSION = "2026-12-02-v2";

export const consentText = (contact: string | undefined): string =>
	"I agree that you may store my email address and my answers and rules from this session so you can contact me about the managed setup waitlist. " +
	(contact ? `To ask for deletion, write to ${contact}.` : "To ask for deletion, write to the contact address (PLACEHOLDER: not set yet).");
