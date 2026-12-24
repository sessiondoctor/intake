import type { FormEvent } from "react";
import { percentNote } from "../logic/rules";
import type { Answers, Question } from "../logic/types";
import { isRequired, nextStep, prevStep, progressOf, toggleSkip } from "../logic/visibility";
import { CONTROL_HEADING } from "../packs/shared";

type Props = {
	questions: readonly Question[];
	answers: Answers;
	skipped?: readonly string[];
	step: number;
	onChange: (a: Answers, step: number, skipped: readonly string[]) => void;
	onDone: () => void;
	onExit: () => void;
};

export const SKIP_LABEL = "Skip, this does not apply";
export const SKIPPED_NOTE = "Skipped. Nothing is applied for this question.";

const asText = (v: string | string[] | undefined): string => (Array.isArray(v) ? v.join(", ") : (v ?? ""));
const asList = (v: string | string[] | undefined): string[] => (Array.isArray(v) ? v : []);

export const canAdvance = (q: Question, answers: Answers): boolean => !isRequired(q) || asText(answers[q.id]).trim() !== "";

const Field = ({ q, value, set }: { q: Question; value: string | string[] | undefined; set: (v: string | string[]) => void }) => {
	if (q.kind === "text") {
		return <textarea id={q.id} rows={q.id === "business_name" ? 1 : 3} value={asText(value)} onChange={(e) => set(e.target.value)} autoFocus />;
	}
	if (q.kind === "number") {
		return <input id={q.id} type="text" inputMode="decimal" value={asText(value)} onChange={(e) => set(e.target.value)} autoFocus />;
	}
	if (q.kind === "multi") {
		const picked = asList(value);
		return (
			<div className="options">
				{q.options!.map((o) => (
					<label key={o.value} className="option">
						<input type="checkbox" checked={picked.includes(o.value)} onChange={() => set(picked.includes(o.value) ? picked.filter((p) => p !== o.value) : [...picked, o.value])} />
						<span>{o.label}</span>
					</label>
				))}
			</div>
		);
	}
	return (
		<div className="options">
			{q.options!.map((o) => (
				<label key={o.value} className="option">
					<input type="radio" name={q.id} checked={value === o.value} onChange={() => set(o.value)} />
					<span>{o.label}</span>
				</label>
			))}
		</div>
	);
};

export const Interview = ({ questions, answers, skipped = [], step, onChange, onDone, onExit }: Props) => {
	const q = questions[step];
	const required = isRequired(q);
	const isSkipped = !required && skipped.includes(q.id);
	const nextAt = nextStep(questions, answers, skipped, step);
	const prevAt = prevStep(questions, answers, skipped, step);
	const last = nextAt === undefined;
	const { position, total } = progressOf(questions, answers, skipped, step);
	const ok = canAdvance(q, answers);
	const next = (e?: FormEvent) => {
		e?.preventDefault();
		if (!ok) return;
		if (nextAt === undefined) onDone();
		else onChange(answers, nextAt, skipped);
	};
	return (
		<form className="card" onSubmit={next} key={q.id}>
			<div className="progress" role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={position} aria-label="Progress">
				<div className="bar" style={{ width: `${(position / total) * 100}%` }} />
			</div>
			<p className="small">
				Question {position} of {total}
			</p>
			{q.section === "control" && (
				<h2 className="small">
					<strong>{CONTROL_HEADING}</strong>
				</h2>
			)}
			<fieldset>
				<legend>
					<label htmlFor={q.id}>{q.prompt}</label>
				</legend>
				{q.hint && <p className="small">{q.hint}</p>}
				{isSkipped ? (
					<div className="skipped" role="status">
						<p>{SKIPPED_NOTE}</p>
						<button type="button" autoFocus onClick={() => onChange(answers, step, toggleSkip(skipped, q, false))}>
							Answer it instead
						</button>
					</div>
				) : (
					<>
						<Field q={q} value={answers[q.id]} set={(v) => onChange({ ...answers, [q.id]: v }, step, skipped)} />
						{q.kind === "number" && percentNote(asText(answers[q.id])) && (
							<p className="error" role="alert">
								{percentNote(asText(answers[q.id]))}
							</p>
						)}
						{!required && (
							<p>
								<button type="button" className="skip" onClick={() => onChange(answers, step, toggleSkip(skipped, q, true))}>
									{SKIP_LABEL}
								</button>
							</p>
						)}
					</>
				)}
			</fieldset>
			<div className="row">
				<button type="button" onClick={() => (prevAt === undefined ? onExit() : onChange(answers, prevAt, skipped))}>
					Back
				</button>
				<button className="primary" type="submit" disabled={!ok}>
					{last ? "See my rules" : "Next"}
				</button>
			</div>
		</form>
	);
};
