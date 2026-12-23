import { useState } from "react";
import type { Profile } from "../logic/profile";
import type { Rule } from "../logic/rules";
import { CLOSING_TEXT, FOOTER_TEXT, MAX_PREPARED_FOR, NOT_ENFORCED_NOTE, RULEBOOK_TITLE, cleanPreparedFor, formatDate, rulebookGroups } from "../logic/rulebook";

const BulletList = ({ title, items }: { title: string; items: string[] }) =>
	items.length === 0 ? null : (
		<>
			<h3>{title}</h3>
			<ul>
				{items.map((i) => (
					<li key={i}>{i}</li>
				))}
			</ul>
		</>
	);

// Pure view of the printed page. Hidden on screen, shown by the print stylesheet in index.css.
export const Rulebook = ({ profile, rules, preparedFor, date }: { profile: Profile; rules: Rule[]; preparedFor: string; date: string }) => {
	const who = cleanPreparedFor(preparedFor);
	return (
		<div className="rulebook">
			<h1>{RULEBOOK_TITLE}</h1>
			<p className="rb-meta">
				<strong>{profile.name}</strong>
				<br />
				Date: {date}
				{who !== "" && (
					<>
						<br />
						Prepared for: {who}
					</>
				)}
			</p>
			<h2>Profile</h2>
			<p>{profile.kind}</p>
			<p>{profile.summary}</p>
			<BulletList title="Repeats every week" items={profile.weekly} />
			<BulletList title="Must never happen" items={profile.neverList} />
			{rulebookGroups(rules).map((g) => (
				<section key={g.status}>
					<h2>{g.title}</h2>
					<ul className="rb-rules">
						{g.rules.map((r) => (
							<li key={r.id} className="rb-rule">
								<p className="rb-text">{r.text}</p>
								{r.note && <p className="rb-note">Your note: {r.note}</p>}
								<p className="rb-note">{NOT_ENFORCED_NOTE}</p>
							</li>
						))}
					</ul>
				</section>
			))}
			<p className="rb-closing">{CLOSING_TEXT}</p>
			<p className="rb-footer">{FOOTER_TEXT}</p>
		</div>
	);
};

// The button, the optional name field, and the hidden printable page. The name lives only in this component's state:
// it is never stored, sent, saved with progress, or added to the handoff. No analytics event is sent.
export const PrintControl = ({ profile, rules }: { profile: Profile; rules: Rule[] }) => {
	const [preparedFor, setPreparedFor] = useState("");
	return (
		<>
			<div className="print-control">
				<label>
					Prepared for (optional, printed only, never saved or sent)
					<input type="text" autoComplete="off" maxLength={MAX_PREPARED_FOR} value={preparedFor} onChange={(e) => setPreparedFor(e.target.value)} />
				</label>
				<button type="button" onClick={() => window.print()}>
					Print or save as PDF
				</button>
			</div>
			<Rulebook profile={profile} rules={rules} preparedFor={preparedFor} date={formatDate(new Date())} />
		</>
	);
};
