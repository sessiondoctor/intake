import { EARLY_ACCESS, VALUE_LINE } from "../copy";

type Props = { onStart: () => void; hasSaved: boolean };

export const Landing = ({ onStart, hasSaved }: Props) => (
	<section className="card">
		<h1>Write down how your kitchen should run</h1>
		<p>{VALUE_LINE}</p>
		<p className="notice" role="note">
			{EARLY_ACCESS}
		</p>
		<p className="small">Your answers stay in this browser until you choose to send them.</p>
		<button className="primary" type="button" onClick={onStart} autoFocus>
			{hasSaved ? "Continue" : "Start"}
		</button>
	</section>
);
