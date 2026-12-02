import { useState } from "react";
import type { EventType } from "../logic/events";
import type { Profile } from "../logic/profile";
import { countStatuses, setParam, setStatus } from "../logic/rules";
import type { Rule, RuleStatus } from "../logic/rules";

type Props = {
	profile: Profile;
	rules: Rule[];
	onRules: (r: Rule[]) => void;
	track: (t: EventType) => void;
	onBack: () => void;
	onNext: () => void;
};

const LABEL: Record<RuleStatus, string> = { proposed: "Not reviewed yet", confirmed: "Confirmed", adjusted: "Adjusted", discarded: "Discarded" };

const RuleCard = ({ rule, rules, onRules, track }: { rule: Rule; rules: Rule[]; onRules: (r: Rule[]) => void; track: (t: EventType) => void }) => {
	const [editing, setEditing] = useState(false);
	const [pct, setPct] = useState(String(rule.params.pct ?? ""));
	const [note, setNote] = useState(rule.note ?? "");

	const confirm = () => {
		onRules(setStatus(rules, rule.id, "confirmed"));
		setEditing(false);
		track("rule_confirmed");
	};
	const discard = () => {
		onRules(setStatus(rules, rule.id, "discarded"));
		setEditing(false);
		track("rule_discarded");
	};
	const save = () => {
		const withPct = "pct" in rule.params ? setParam(rules, rule.id, "pct", Number(pct)) : rules;
		onRules(setStatus(withPct, rule.id, "adjusted", note.trim() || undefined));
		setEditing(false);
		track("rule_adjusted");
	};

	return (
		<li className={`rule ${rule.status}`}>
			<p className="rule-text">{rule.text}</p>
			<p className="small status">
				{LABEL[rule.status]}
				{rule.note ? `. Note: ${rule.note}` : ""}
			</p>
			<div className="row">
				<button type="button" onClick={confirm} aria-pressed={rule.status === "confirmed"}>
					Confirm
				</button>
				<button type="button" onClick={() => setEditing(!editing)} aria-expanded={editing}>
					Adjust
				</button>
				<button type="button" onClick={discard} aria-pressed={rule.status === "discarded"}>
					Discard
				</button>
			</div>
			{editing && (
				<div className="editor">
					{"pct" in rule.params && (
						<label>
							Percent (1 to 100)
							<input type="text" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} />
						</label>
					)}
					<label>
						Your note (optional)
						<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
					</label>
					<button className="primary" type="button" onClick={save}>
						Save adjustment
					</button>
				</div>
			)}
		</li>
	);
};

export const Results = ({ profile, rules, onRules, track, onBack, onNext }: Props) => {
	const c = countStatuses(rules);
	return (
		<section className="card">
			<h1>Your profile</h1>
			<div className="profile">
				<h2>{profile.name}</h2>
				<p>{profile.summary}</p>
				{profile.neverList.length > 0 && (
					<>
						<h3>Must never happen</h3>
						<ul>
							{profile.neverList.map((n) => (
								<li key={n}>{n}</li>
							))}
						</ul>
					</>
				)}
			</div>
			<h2>Proposed rules</h2>
			<p className="small">Confirm each rule, adjust it, or discard it. These are proposals only. Nothing runs on your behalf today.</p>
			<ul className="rules">
				{rules.map((r) => (
					<RuleCard key={r.id} rule={r} rules={rules} onRules={onRules} track={track} />
				))}
			</ul>
			<p className="small" aria-live="polite">
				{c.confirmed} confirmed, {c.adjusted} adjusted, {c.discarded} discarded, {c.proposed} not reviewed yet.
			</p>
			<div className="row">
				<button type="button" onClick={onBack}>
					Back to questions
				</button>
				<button className="primary" type="button" onClick={onNext}>
					Done reviewing
				</button>
			</div>
		</section>
	);
};
