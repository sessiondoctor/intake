import { packHref } from "../logic/gaps";
import { NOT_SURE_LABEL, NOT_SURE_NOTE, PICKER_CHOICES, PICKER_HEADING } from "../packs/picker";

type Props = { gaps?: readonly string[]; notSure: boolean; onNotSure: () => void };

// Neutral first screen: no pack is assumed. Each choice is a plain link to the same page with ?pack=<id> (and the doctor gaps when the link had them).
export const Picker = ({ gaps = [], notSure, onNotSure }: Props) => (
	<section className="card">
		<h1>{PICKER_HEADING}</h1>
		<ul className="picker">
			{PICKER_CHOICES.map((c) => (
				<li key={c.id}>
					<a href={packHref(c.id, gaps)}>{c.label}</a>
				</li>
			))}
		</ul>
		<p className="small">
			<button type="button" aria-expanded={notSure} onClick={onNotSure}>
				{NOT_SURE_LABEL}
			</button>
		</p>
		{notSure && (
			<p className="notice" role="note">
				{NOT_SURE_NOTE}
			</p>
		)}
	</section>
);
