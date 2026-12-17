export const PRODUCT_NAME = "SessionDoctor";

export const EARLY_ACCESS = `${PRODUCT_NAME} early access. Today you get a business profile and a list of proposed rules. You can also create a workspace to review what your agents do.`;

// Bump the version whenever the consent wording changes: it is stored with each submission.
export const CONSENT_VERSION = "2026-12-17-v5";

export const consentText = (contact: string | undefined): string =>
	`I agree that ${PRODUCT_NAME} may store my email address and my answers and rules from this session, create a workspace for me with those rules as its starting policy, and email me a link to sign in to it. ${PRODUCT_NAME} may also contact me about setting up my workspace. ` +
	(contact ? `To ask for deletion of the workspace and my data, write to ${contact}.` : "To ask for deletion of the workspace and my data, write to the contact address (PLACEHOLDER: not set yet).");
