import { useState } from "react";
import { EARLY_ACCESS } from "../copy";
import { packHref } from "../logic/gaps";
import { PACKS } from "../packs";
import type { Pack } from "../packs/types";

type Props = { pack: Pack; onStart: () => void; hasSaved: boolean; onStartOver?: () => void; gaps?: readonly string[] };

// Two steps in the page, no browser dialog: Start over asks, then clears.
const StartOver = ({ onConfirm }: { onConfirm: () => void }) => {
	const [asking, setAsking] = useState(false);
	return asking ? (
		<p className="small">
			Clear the answers saved in this browser?{" "}
			<button type="button" onClick={onConfirm}>
				Yes, clear them
			</button>{" "}
			<button type="button" onClick={() => setAsking(false)}>
				Keep them
			</button>
		</p>
	) : (
		<p className="small">
			<button type="button" onClick={() => setAsking(true)}>
				Start over
			</button>
		</p>
	);
};

export const Landing = ({ pack, onStart, hasSaved, onStartOver, gaps = [] }: Props) => (
	<section className="card">
		<h1>{pack.headline}</h1>
		<p>{pack.valueLine}</p>
		<p className="notice" role="note">
			{EARLY_ACCESS}
		</p>
		<p className="small">Your answers stay in this browser until you choose to send them.</p>
		<nav aria-label="Other kinds of business" className="small">
			<p>Not this kind of business? Choose yours:</p>
			<ul>
				{Object.values(PACKS).map((p) => (
					<li key={p.id}>{p.id === pack.id ? <strong>{p.title}</strong> : <a href={packHref(p.id, gaps)}>{p.title}</a>}</li>
				))}
			</ul>
		</nav>
		<button className="primary" type="button" onClick={onStart} autoFocus>
			{hasSaved ? "Continue" : "Start"}
		</button>
		{hasSaved && onStartOver && <StartOver onConfirm={onStartOver} />}
	</section>
);
