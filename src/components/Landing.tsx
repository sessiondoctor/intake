import { EARLY_ACCESS } from "../copy";
import type { Pack } from "../packs/types";

type Props = { pack: Pack; onStart: () => void; hasSaved: boolean };

export const Landing = ({ pack, onStart, hasSaved }: Props) => (
	<section className="card">
		<h1>{pack.headline}</h1>
		<p>{pack.valueLine}</p>
		<p className="notice" role="note">
			{EARLY_ACCESS}
		</p>
		<p className="small">Your answers stay in this browser until you choose to send them.</p>
		<button className="primary" type="button" onClick={onStart} autoFocus>
			{hasSaved ? "Continue" : "Start"}
		</button>
	</section>
);
