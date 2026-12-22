import { useRef, useState } from "react";
import { CONSENT_VERSION, EARLY_ACCESS, consentText } from "../copy";
import { api } from "../logic/api";
import { toMarkdown } from "../logic/export";
import type { Extras } from "../logic/export";
import { isValidEmail } from "../logic/events";
import type { EventType } from "../logic/events";
import type { Profile } from "../logic/profile";
import type { Rule } from "../logic/rules";
import type { Pack } from "../packs/types";
import { PrintControl } from "./Rulebook";

type Props = { pack: Pack; profile: Profile; rules: Rule[]; session: string; track: (t: EventType) => void; onBack: () => void; extras?: Extras; onNextCustomer?: () => void };

const CALL_URL: string | undefined = import.meta.env.VITE_CALL_URL || undefined;
// Where a person writes to ask for deletion. Set VITE_CONTACT_EMAIL before bun run build; until then sending is switched off.
const CONTACT_EMAIL: string | undefined = import.meta.env.VITE_CONTACT_EMAIL || undefined;

// Owner-approved text above the workspace form. Not the consent text.
export const WORKSPACE_EXPLAINER = "A workspace keeps these rules for you and lets your agent check with it before it acts. The agent sends what it plans to do, the workspace checks it against your rules, and you approve or decline on a web page. Today this is a rehearsal: nothing is carried out for you, and your agent still does the work. You do not need a workspace to use the downloaded rules.";

export const download = (name: string, markdown: string): void => {
	const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
	const a = document.createElement("a");
	a.href = url;
	a.download = name;
	a.click();
	URL.revokeObjectURL(url);
};

// Pure view: a booking link when one is set, else a plain email line, else nothing. A set-up note never reaches a visitor.
export const TalkToPerson = ({ callUrl, contactEmail, onCall }: { callUrl?: string; contactEmail?: string; onCall?: () => void }) => {
	if (callUrl) {
		return (
			<>
				<h2>Talk to a person (optional)</h2>
				<a className="button" href={callUrl} target="_blank" rel="noopener noreferrer" onClick={onCall}>
					Book a call
				</a>
			</>
		);
	}
	if (contactEmail) {
		return (
			<>
				<h2>Talk to a person (optional)</h2>
				<p>
					Write to <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.
				</p>
			</>
		);
	}
	return null;
};

export const Exit = ({ pack, profile, rules, session, track, onBack, extras, onNextCustomer }: Props) => {
	const [email, setEmail] = useState("");
	const [ownerName, setOwnerName] = useState("");
	const [consent, setConsent] = useState(false);
	const [message, setMessage] = useState("");
	const [sent, setSent] = useState(false);
	const sentEmails = useRef(new Set<string>());

	const submit = async (e: React.FormEvent) => {
		e.preventDefault();
		const clean = email.trim().toLowerCase();
		if (!isValidEmail(clean)) return setMessage("That email address does not look right. Please check it. Your answers are kept.");
		if (!consent) return setMessage("Please tick the box to agree before sending.");
		if (sentEmails.current.has(clean)) return setMessage("This email was already sent. Thank you.");
		try {
			const res = await fetch(api("submit"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: clean, ...(ownerName.trim() ? { ownerName: ownerName.trim() } : {}), consent: true, consentVersion: CONSENT_VERSION, session, pack: pack.id, profile, rules }) });
			if (!res.ok) return setMessage("Sorry, that could not be sent. Your answers are kept. Please try again.");
			sentEmails.current.add(clean);
			setSent(true);
			setMessage("Thank you. We are setting up your workspace and will email you a sign-in link.");
			track("email_given");
		} catch {
			setMessage("Sorry, that could not be sent. Your answers are kept. Please try again.");
		}
	};

	return (
		<section className="card">
			<h1>Take it with you</h1>
			<p className="notice">{EARLY_ACCESS}</p>
			<button className="primary" type="button" onClick={() => download(pack.scan ? "site-profile-and-rules.md" : "business-profile-and-rules.md", toMarkdown(profile, rules, extras))}>
				Download profile and rules
			</button>
			<p className="small">The file is saved in this device's Downloads folder. It stays there after Next customer. Delete it from Downloads if the device is shared.</p>
			<PrintControl profile={profile} rules={rules} />
			<h2>Create your workspace (optional)</h2>
			<p>{WORKSPACE_EXPLAINER}</p>
			<form onSubmit={submit} noValidate>
				<label>
					Email address
					<input type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} disabled={sent} />
				</label>
				<label>
					Your name (optional)
					<input type="text" autoComplete="off" maxLength={200} value={ownerName} onChange={(e) => setOwnerName(e.target.value)} disabled={sent} />
				</label>
				<label className="option">
					<input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} disabled={sent} />
					<span>{consentText(CONTACT_EMAIL)}</span>
				</label>
				{!CONTACT_EMAIL && <p className="placeholder">Deletion contact: PLACEHOLDER, not set yet (set VITE_CONTACT_EMAIL). Sending is off until it is set.</p>}
				<button className="primary" type="submit" disabled={sent || !CONTACT_EMAIL}>
					Send
				</button>
				<p className="small" role="status" aria-live="polite">
					{message}
				</p>
			</form>
			<TalkToPerson callUrl={CALL_URL} contactEmail={CONTACT_EMAIL} onCall={() => track("call_clicked")} />
			<div className="row">
				<button type="button" onClick={onBack}>
					Back to rules
				</button>
				{onNextCustomer && (
					<button className="primary" type="button" onClick={onNextCustomer}>
						Next customer
					</button>
				)}
			</div>
			{onNextCustomer && <p className="small">Next customer clears every answer and finding from this tablet. Download first if you want a copy.</p>}
		</section>
	);
};
