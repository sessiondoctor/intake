import type { FormEvent } from "react";
import { percentNote } from "../logic/rules";
import type { Answers, Question } from "../logic/types";

type Props = {
	questions: readonly Question[];
	answers: Answers;
	step: number;
	onChange: (a: Answers, step: number) => void;
	onDone: () => void;
	onExit: () => void;
};

const asText = (v: string | string[] | undefined): string => (Array.isArray(v) ? v.join(", ") : (v ?? ""));
const asList = (v: string | string[] | undefined): string[] => (Array.isArray(v) ? v : []);

export const canAdvance = (q: Question, answers: Answers): boolean => q.id !== "business_name" || asText(answers[q.id]).trim() !== "";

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

export const Interview = ({ questions, answers, step, onChange, onDone, onExit }: Props) => {
	const q = questions[step];
	const last = step === questions.length - 1;
	const ok = canAdvance(q, answers);
	const next = (e?: FormEvent) => {
		e?.preventDefault();
		if (!ok) return;
		if (last) onDone();
		else onChange(answers, step + 1);
	};
	return (
		<form className="card" onSubmit={next} key={q.id}>
			<div className="progress" role="progressbar" aria-valuemin={1} aria-valuemax={questions.length} aria-valuenow={step + 1} aria-label="Progress">
				<div className="bar" style={{ width: `${((step + 1) / questions.length) * 100}%` }} />
			</div>
			<p className="small">
				Question {step + 1} of {questions.length}
			</p>
			<fieldset>
				<legend>
					<label htmlFor={q.id}>{q.prompt}</label>
				</legend>
				{q.hint && <p className="small">{q.hint}</p>}
				<Field q={q} value={answers[q.id]} set={(v) => onChange({ ...answers, [q.id]: v }, step)} />
				{q.kind === "number" && percentNote(asText(answers[q.id])) && (
					<p className="error" role="alert">
						{percentNote(asText(answers[q.id]))}
					</p>
				)}
			</fieldset>
			<div className="row">
				<button type="button" onClick={() => (step === 0 ? onExit() : onChange(answers, step - 1))}>
					Back
				</button>
				<button className="primary" type="submit" disabled={!ok}>
					{last ? "See my rules" : "Next"}
				</button>
			</div>
		</form>
	);
};
