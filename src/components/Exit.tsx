import { useRef, useState } from "react";
import { CONSENT_TEXT, EARLY_ACCESS } from "../copy";
import { toMarkdown } from "../logic/export";
import type { Extras } from "../logic/export";
import { isValidEmail } from "../logic/events";
import type { EventType } from "../logic/events";
import type { Profile } from "../logic/profile";
import type { Rule } from "../logic/rules";
import type { Pack } from "../packs/types";

type Props = { pack: Pack; profile: Profile; rules: Rule[]; session: string; track: (t: EventType) => void; onBack: () => void; extras?: Extras; onNextCustomer?: () => void };

const CALL_URL: string | undefined = import.meta.env.VITE_CALL_URL || undefined;

export const download = (name: string, markdown: string): void => {
	const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
	const a = document.createElement("a");
	a.href = url;
	a.download = name;
	a.click();
	URL.revokeObjectURL(url);
};

export const Exit = ({ pack, profile, rules, session, track, onBack, extras, onNextCustomer }: Props) => {
	const [email, setEmail] = useState("");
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
			const res = await fetch("/submit", { method: "POST", body: JSON.stringify({ email: clean, consent: true, session, pack: pack.id, profile, rules }) });
			if (!res.ok) return setMessage("Sorry, that could not be sent. Your answers are kept. Please try again.");
			sentEmails.current.add(clean);
			setSent(true);
			setMessage("Thank you. You are on the waitlist.");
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
			<h2>Join the waitlist (optional)</h2>
			<form onSubmit={submit} noValidate>
				<label>
					Email address
					<input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={sent} />
				</label>
				<label className="option">
					<input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} disabled={sent} />
					<span>{CONSENT_TEXT}</span>
				</label>
				<button className="primary" type="submit" disabled={sent}>
					Send
				</button>
				<p className="small" role="status" aria-live="polite">
					{message}
				</p>
			</form>
			<h2>Talk to a person (optional)</h2>
			{CALL_URL ? (
				<a className="button" href={CALL_URL} target="_blank" rel="noopener noreferrer" onClick={() => track("call_clicked")}>
					Book a call
				</a>
			) : (
				<p className="placeholder">Book-a-call link: PLACEHOLDER, not set yet (set VITE_CALL_URL).</p>
			)}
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
