import { useState } from "react";
import type { RuleStatus } from "../logic/rules";
import { setFindingStatus } from "../scan/findings";
import type { SiteFinding } from "../scan/findings";

type Props = { findings: SiteFinding[]; onChange: (f: SiteFinding[]) => void; onBack: () => void; onNext: () => void };

const LABEL: Record<RuleStatus, string> = { proposed: "Not reviewed yet", confirmed: "Confirmed", adjusted: "Adjusted", discarded: "Discarded" };

const FindingCard = ({ finding, findings, onChange }: { finding: SiteFinding; findings: SiteFinding[]; onChange: (f: SiteFinding[]) => void }) => {
	const [editing, setEditing] = useState(false);
	const [value, setValue] = useState(finding.value);

	return (
		<li className={`rule ${finding.status}`}>
			<h3>{finding.label}</h3>
			<p className="rule-text">{finding.value}</p>
			<p className="small">
				{LABEL[finding.status]}. Found on: {finding.source}
			</p>
			<div className="row">
				<button type="button" onClick={() => onChange(setFindingStatus(findings, finding.id, "confirmed"))} aria-pressed={finding.status === "confirmed"}>
					Correct
				</button>
				<button type="button" onClick={() => setEditing(!editing)} aria-expanded={editing}>
					Fix
				</button>
				<button type="button" onClick={() => onChange(setFindingStatus(findings, finding.id, "discarded"))} aria-pressed={finding.status === "discarded"}>
					Ignore
				</button>
			</div>
			{editing && (
				<div className="editor">
					<label>
						What it should say
						<textarea rows={2} value={value} onChange={(e) => setValue(e.target.value)} />
					</label>
					<button
						className="primary"
						type="button"
						onClick={() => {
							onChange(setFindingStatus(findings, finding.id, "adjusted", value.trim() || finding.value));
							setEditing(false);
						}}
					>
						Save
					</button>
				</div>
			)}
		</li>
	);
};

export const Findings = ({ findings, onChange, onBack, onNext }: Props) => (
	<section className="card">
		<h1>What we found on your site</h1>
		<p className="small">Check each item. Mark it correct, fix it, or ignore it. This only reads your public pages. Nothing on your site is changed.</p>
		<ul className="rules">
			{findings.map((f) => (
				<FindingCard key={f.id} finding={f} findings={findings} onChange={onChange} />
			))}
		</ul>
		<div className="row">
			<button type="button" onClick={onBack}>
				Back
			</button>
			<button className="primary" type="button" onClick={onNext}>
				Continue to questions
			</button>
		</div>
	</section>
);
