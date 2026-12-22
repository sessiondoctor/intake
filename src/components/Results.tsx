import { useState } from "react";
import type { EventType } from "../logic/events";
import type { Profile } from "../logic/profile";
import { TEMPLATES, adjustRule, countStatuses, setStatus } from "../logic/rules";
import type { Rule, RuleStatus } from "../logic/rules";
import type { SkippedItem } from "../packs/compile";
import { PrintControl } from "./Rulebook";

type Props = {
	profile: Profile;
	rules: Rule[];
	onRules: (r: Rule[]) => void;
	track: (t: EventType) => void;
	onBack: () => void;
	onNext: () => void;
	checklist?: string[];
	skipped?: SkippedItem[];
};

export const skippedNote = (item: SkippedItem): string => (item.ruleCount > 0 ? "Skipped: this rule is not applied" : "Skipped: this answer is not used");

const LABEL: Record<RuleStatus, string> = { proposed: "Not reviewed yet", confirmed: "Confirmed", adjusted: "Adjusted", discarded: "Discarded" };

const RuleCard = ({ rule, rules, onRules, track }: { rule: Rule; rules: Rule[]; onRules: (r: Rule[]) => void; track: (t: EventType) => void }) => {
	const [editing, setEditing] = useState(false);
	const keys = Object.keys(rule.params);
	const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(keys.map((k) => [k, String(rule.params[k])])));
	const [note, setNote] = useState(rule.note ?? "");
	const [errors, setErrors] = useState<Record<string, string>>({});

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
		// A value that is not accepted changes nothing: the rule stays as it was, no event is sent, and the editor says why.
		const result = adjustRule(rules, rule, values, note);
		setErrors(result.errors);
		if (!result.ok) return;
		onRules(result.rules);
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
					{keys.map((k) => (
						<label key={k}>
							{TEMPLATES[rule.id]?.params[k]?.label ?? k}
							<input type="text" inputMode="decimal" value={values[k]} aria-invalid={errors[k] ? true : undefined} onChange={(e) => setValues({ ...values, [k]: e.target.value })} />
							{errors[k] && (
								<span className="error" role="alert">
									{errors[k]}
								</span>
							)}
						</label>
					))}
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

export const Results = ({ profile, rules, onRules, track, onBack, onNext, checklist = [], skipped = [] }: Props) => {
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
			{skipped.length > 0 && (
				<>
					<h2>Skipped questions</h2>
					<ul className="skipped-list">
						{skipped.map((item) => (
							<li key={item.id}>
								{item.prompt}
								<span className="small"> {skippedNote(item)}</span>
							</li>
						))}
					</ul>
				</>
			)}
			{checklist.length > 0 && (
				<>
					<h2>How an agent would get access</h2>
					<ul>
						{checklist.map((c) => (
							<li key={c}>{c}</li>
						))}
					</ul>
				</>
			)}
			<PrintControl profile={profile} rules={rules} />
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
