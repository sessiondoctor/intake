import { useState } from "react";
import { EARLY_ACCESS } from "../copy";
import type { Pack } from "../packs/types";

type Props = { pack: Pack; onStart: () => void; hasSaved: boolean; onStartOver?: () => void; chooseAgain?: string };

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

export const Landing = ({ pack, onStart, hasSaved, onStartOver, chooseAgain }: Props) => (
	<section className="card">
		<h1>{pack.headline}</h1>
		<p>{pack.valueLine}</p>
		<p className="notice" role="note">
			{EARLY_ACCESS}
		</p>
		<p className="small">Your answers stay in this browser until you choose to send them.</p>
		{chooseAgain !== undefined && (
			<p className="small">
				<a href={chooseAgain}>Not your kind of business? Choose again</a>
			</p>
		)}
		<button className="primary" type="button" onClick={onStart} autoFocus>
			{hasSaved ? "Continue" : "Start"}
		</button>
		{hasSaved && onStartOver && <StartOver onConfirm={onStartOver} />}
	</section>
);
