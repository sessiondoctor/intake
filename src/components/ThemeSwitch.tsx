import { useEffect, useState } from "react";
import { CHOICES, KEY, applyChoice, choiceFor, readChoice, showChoice } from "../theme";
import type { Choice } from "../theme";

const label = (choice: Choice): string => `${choice[0]!.toUpperCase()}${choice.slice(1)}`;

export const ThemeSwitch = ({ initial = "system" }: { initial?: Choice }) => {
	const [choice, setChoice] = useState<Choice>(initial);
	useEffect(() => {
		setChoice(readChoice());
		const onStorage = (e: StorageEvent) => {
			if (e.key !== null && e.key !== KEY) return;
			const next = readChoice();
			showChoice(next);
			setChoice(next);
		};
		window.addEventListener("storage", onStorage);
		return () => window.removeEventListener("storage", onStorage);
	}, []);
	const pick = (value: string) => {
		const next = choiceFor(value);
		applyChoice(next);
		setChoice(next);
	};
	return (
		<div className="theme-switch" role="group" aria-label="Colour theme">
			{CHOICES.map((c) => (
				<button key={c} type="button" aria-pressed={c === choice} onClick={() => pick(c)}>
					{label(c)}
				</button>
			))}
		</div>
	);
};
