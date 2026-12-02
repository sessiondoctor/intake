import { useCallback, useMemo, useRef, useState } from "react";
import { Exit } from "./components/Exit";
import { Interview } from "./components/Interview";
import { Landing } from "./components/Landing";
import { Results } from "./components/Results";
import { createEvent, isOwnSession, shouldSend } from "./logic/events";
import type { EventType } from "./logic/events";
import { buildProfile } from "./logic/profile";
import { compileRules } from "./logic/rules";
import type { Rule } from "./logic/rules";
import { QUESTIONS } from "./logic/questions";
import type { Answers } from "./logic/types";
import { newSession, readStore, writeStore } from "./storage";

type Stage = "landing" | "interview" | "results" | "exit";

const STORE_KEY = "intake-v1";

const loadSaved = (): { answers: Answers; step: number } => {
	try {
		const raw = readStore(STORE_KEY);
		const v = raw ? JSON.parse(raw) : null;
		if (v && typeof v.answers === "object" && typeof v.step === "number") return { answers: v.answers, step: Math.min(Math.max(0, v.step), QUESTIONS.length - 1) };
	} catch {
		// ignore a damaged saved state
	}
	return { answers: {}, step: 0 };
};

export const App = () => {
	const saved = useMemo(loadSaved, []);
	const [stage, setStage] = useState<Stage>("landing");
	const [answers, setAnswers] = useState<Answers>(saved.answers);
	const [step, setStep] = useState(saved.step);
	const [rules, setRules] = useState<Rule[]>([]);
	const session = useRef(newSession()).current;
	const own = useMemo(() => isOwnSession(window.location.search, readStore("own")), []);

	const track = useCallback(
		(type: EventType) => {
			if (!shouldSend(own)) return;
			fetch("/event", { method: "POST", body: JSON.stringify(createEvent(type, session)), keepalive: true }).catch(() => undefined);
		},
		[own, session],
	);

	const persist = (a: Answers, s: number) => writeStore(STORE_KEY, JSON.stringify({ answers: a, step: s }));

	const onAnswers = (a: Answers, s: number) => {
		setAnswers(a);
		setStep(s);
		persist(a, s);
	};

	const start = () => {
		track("started");
		setStage("interview");
	};

	const finish = () => {
		setRules(compileRules(answers));
		track("completed");
		setStage("results");
	};

	const profile = useMemo(() => buildProfile(answers), [answers]);

	return (
		<main className="page">
			{own && <p className="own">Own session: no events are sent.</p>}
			{stage === "landing" && <Landing onStart={start} hasSaved={Object.keys(saved.answers).length > 0} />}
			{stage === "interview" && <Interview answers={answers} step={step} onChange={onAnswers} onDone={finish} onExit={() => setStage("landing")} />}
			{stage === "results" && <Results profile={profile} rules={rules} onRules={setRules} track={track} onBack={() => setStage("interview")} onNext={() => setStage("exit")} />}
			{stage === "exit" && <Exit profile={profile} rules={rules} session={session} track={track} onBack={() => setStage("results")} />}
		</main>
	);
};
