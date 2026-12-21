import { GAP_BANNER, missingLine } from "../logic/gaps";

type Props = { missing: readonly string[] };

// Not dismissible: one short line that scrolls away with the page.
export const GapBanner = ({ missing }: Props) => {
	const line = missingLine(missing);
	return (
		<div className="gap-banner" role="note">
			<p>{GAP_BANNER}</p>
			{line && <p className="small">{line}</p>}
		</div>
	);
};
