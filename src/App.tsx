import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Exit } from "./components/Exit";
import { Findings } from "./components/Findings";
import { GapBanner } from "./components/GapBanner";
import { Interview } from "./components/Interview";
import { Landing } from "./components/Landing";
import { Picker } from "./components/Picker";
import { Results } from "./components/Results";
import { Scan } from "./components/Scan";
import { ThemeSwitch } from "./components/ThemeSwitch";
import { api } from "./logic/api";
import { createEvent, isOwnSession, shouldSend } from "./logic/events";
import type { EventType } from "./logic/events";
import { fromViewStep, missingGaps, orderForGaps, parseGaps, startStep, toViewStep } from "./logic/gaps";
import type { Rule } from "./logic/rules";
import { parseSaved, serializeSaved } from "./logic/saved";
import type { Answers } from "./logic/types";
import { activeAnswers } from "./logic/visibility";
import { PRODUCT_NAME } from "./copy";
import { IDLE_LIMIT_MS, keysToClear, kioskMode, resetAll, resetApplies, shouldReset } from "./kiosk";
import { isPackId, selectPack, storeKey } from "./packs";
import { compileFor, profileFor, skippedFor } from "./packs/compile";
import { chooseAgainHref, pickerFor } from "./packs/picker";
import { checklistFor, platformOf } from "./scan/checklist";
import { buildFindings } from "./scan/findings";
import type { SiteFinding } from "./scan/findings";
import { newSession, readStore, writeStore } from "./storage";

type Stage = "landing" | "scan" | "findings" | "interview" | "results" | "exit";

type ScanState = { findings: SiteFinding[]; stack: string[] };

const loadScan = (key: string): ScanState | null => {
	try {
		const raw = readStore(key);
		const v = raw ? JSON.parse(raw) : null;
		if (v && Array.isArray(v.findings) && Array.isArray(v.stack)) return { findings: v.findings, stack: v.stack };
	} catch {
		// ignore a damaged saved state
	}
	return null;
};

const Flow = () => {
	const pack = useMemo(() => selectPack(window.location.search, import.meta.env.VITE_PACK), []);
	useEffect(() => {
		document.title = `${pack.title} - ${PRODUCT_NAME}`;
	}, [pack]);
	const key = storeKey(pack);
	const saved = useMemo(() => parseSaved(readStore(key), pack.questions), [key, pack]);
	const [stage, setStage] = useState<Stage>("landing");
	const [answers, setAnswers] = useState<Answers>(saved.answers);
	// Gap ids from the doctor link: read once, kept in memory only, never saved and never sent. With no pack chosen yet they wait for the picker links.
	const linkGaps = useMemo(() => parseGaps(window.location.search), []);
	const packChosen = useMemo(() => isPackId(new URLSearchParams(window.location.search).get("pack")) || isPackId(import.meta.env.VITE_PACK), []);
	const gaps = useMemo(() => (packChosen ? linkGaps : []), [packChosen, linkGaps]);
	const shown = useMemo(() => orderForGaps(pack.questions, pack.id, gaps), [pack, gaps]);
	const missing = useMemo(() => missingGaps(pack.id, gaps), [pack, gaps]);
	const [step, setStep] = useState(() => startStep(shown, pack.questions, Object.keys(saved.answers).length === 0 && saved.skipped.length === 0, saved.step));
	const [skipped, setSkipped] = useState<readonly string[]>(saved.skipped);
	const [rules, setRules] = useState<Rule[]>([]);
	const scanKey = `${key}-scan`;
	const [scanState, setScanState] = useState<ScanState | null>(() => (pack.scan ? loadScan(scanKey) : null));
	const lastActivity = useRef(Date.now());
	const hasData = Object.keys(answers).length > 0 || skipped.length > 0 || scanState !== null;
	const session = useRef(newSession()).current;
	const kiosk = useMemo(() => kioskMode(window.location.search), []);
	const own = useMemo(() => isOwnSession(window.location.search, readStore("own")), []);

	const track = useCallback(
		(type: EventType) => {
			if (!shouldSend(own)) return;
			fetch(api("event"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(createEvent(type, session, undefined, pack.id)), keepalive: true }).catch(() => undefined);
		},
		[own, pack, session],
	);

	const persist = (a: Answers, s: number, sk: readonly string[]) => writeStore(key, serializeSaved({ answers: a, step: s, skipped: sk }));

	const onAnswers = (a: Answers, s: number, sk: readonly string[] = skipped) => {
		setAnswers(a);
		setStep(s);
		setSkipped(sk);
		persist(a, s, sk);
	};

	const start = () => {
		track("started");
		setStage(pack.scan ? "scan" : "interview");
	};

	const onScanned = (result: { pages: Parameters<typeof buildFindings>[0]; headers: Parameters<typeof buildFindings>[1] }) => {
		const state = { findings: buildFindings(result.pages, result.headers), stack: [...new Set(result.pages.flatMap((p) => p.stackHints))] };
		setScanState(state);
		writeStore(scanKey, JSON.stringify(state));
		const platform = platformOf(state.stack);
		if (platform && answers.site_platform === undefined) onAnswers({ ...answers, site_platform: platform }, step);
		setStage("findings");
	};

	const onFindings = (findings: SiteFinding[]) => {
		const state = { findings, stack: scanState?.stack ?? [] };
		setScanState(state);
		writeStore(scanKey, JSON.stringify(state));
	};

	// Clears answers, findings, and stored data, then reloads so no state stays in memory.
	const nextCustomer = useCallback(() => {
		let stored: string[] = [];
		try {
			stored = Object.keys(window.localStorage);
		} catch {
			// blocked storage: only the known keys below are tried
		}
		resetAll(window.localStorage, [...new Set([key, scanKey, ...keysToClear(stored)])]);
		window.location.reload();
	}, [key, scanKey]);

	useEffect(() => {
		if (!resetApplies(kiosk, stage, hasData, false)) return;
		const touch = () => {
			lastActivity.current = Date.now();
		};
		const events = ["pointerdown", "keydown", "touchstart", "scroll"] as const;
		for (const e of events) window.addEventListener(e, touch, { passive: true });
		const timer = window.setInterval(() => {
			if (shouldReset(lastActivity.current, Date.now(), IDLE_LIMIT_MS)) nextCustomer();
		}, 5000);
		return () => {
			for (const e of events) window.removeEventListener(e, touch);
			window.clearInterval(timer);
		};
	}, [kiosk, stage, hasData, nextCustomer]);

	// Kiosk mode (shared tablet): going back to the start clears what this owner entered. Otherwise saved answers stay.
	const toLanding = () => (kiosk ? nextCustomer() : setStage("landing"));

	// Clears only this pack's saved answers and scan results; the page state is reset in place.
	const startOver = () => {
		resetAll(window.localStorage, [key, scanKey]);
		setAnswers({});
		setStep(startStep(shown, pack.questions, true, 0));
		setSkipped([]);
		setScanState(null);
		setRules([]);
	};

	const askReset = () => {
		if (window.confirm("Clear every answer and finding on this tablet and start the next customer? Anything not downloaded is lost.")) nextCustomer();
	};

	const finish = () => {
		setRules(compileFor(pack, answers, skipped));
		track("completed");
		setStage("results");
	};

	const profile = useMemo(() => profileFor(pack, answers, skipped), [pack, answers, skipped]);
	const skippedItems = useMemo(() => skippedFor(pack, answers, skipped), [pack, answers, skipped]);

	const checklist = useMemo(() => (pack.scan ? checklistFor(scanState?.stack ?? [], activeAnswers(pack.questions, answers, skipped)) : []), [pack, scanState, answers, skipped]);
	const extras = useMemo(() => (pack.scan ? { findings: scanState?.findings ?? [], checklist } : undefined), [pack, scanState, checklist]);

	return (
		<main className="page">
			<ThemeSwitch />
			{own && <p className="own">Own session: no events are sent.</p>}
			{resetApplies(kiosk, stage, hasData, false) && (
				<p className="row">
					<button type="button" onClick={askReset}>
						Next customer
					</button>
				</p>
			)}
			{stage === "landing" && <Landing pack={pack} chooseAgain={chooseAgainHref(window.location.search, import.meta.env.VITE_PACK, linkGaps)} onStart={start} hasSaved={Object.keys(answers).length > 0 || skipped.length > 0} onStartOver={startOver} />}
			{stage === "scan" && <Scan onResult={onScanned} onSkip={() => setStage("interview")} onBack={toLanding} />}
			{stage === "findings" && scanState && <Findings findings={scanState.findings} onChange={onFindings} onBack={() => setStage("scan")} onNext={() => setStage("interview")} />}
			{stage === "interview" && gaps.length > 0 && <GapBanner missing={missing} />}
			{stage === "interview" && <Interview questions={shown} answers={answers} skipped={skipped} step={toViewStep(shown, pack.questions, step)} onChange={(a, s, sk) => onAnswers(a, fromViewStep(shown, pack.questions, s), sk)} onDone={finish} onExit={toLanding} />}
			{stage === "results" && <Results profile={profile} rules={rules} skipped={skippedItems} onRules={setRules} track={track} onBack={() => setStage("interview")} onNext={() => setStage("exit")} checklist={checklist} />}
			{stage === "exit" && <Exit pack={pack} profile={profile} rules={rules} session={session} track={track} onBack={() => setStage("results")} extras={extras} onNextCustomer={kiosk ? askReset : undefined} />}
		</main>
	);
};

// No pack chosen yet: a neutral screen. The doctor banner shows when the link carried gap ids; the ids stay in memory and ride on the choice links only.
const PickerPage = () => {
	const linkGaps = useMemo(() => parseGaps(window.location.search), []);
	const [notSure, setNotSure] = useState(false);
	return (
		<main className="page">
			<ThemeSwitch />
			{linkGaps.length > 0 && <GapBanner missing={[]} />}
			<Picker gaps={linkGaps} notSure={notSure} onNotSure={() => setNotSure(true)} />
		</main>
	);
};

export const App = () => {
	const picker = useMemo(() => pickerFor(window.location.search, import.meta.env.VITE_PACK), []);
	return picker ? <PickerPage /> : <Flow />;
};
