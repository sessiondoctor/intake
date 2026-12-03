import { useState } from "react";
import { api } from "../logic/api";
import type { ScanResult } from "../scan";

type Props = { onResult: (r: Extract<ScanResult, { ok: true }>) => void; onSkip: () => void; onBack: () => void };

const CLIENT_TIMEOUT_MS = 30000;

export const normalizeUrl = (raw: string): string => {
	const t = raw.trim();
	return t === "" || /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`;
};

const failure = (status: number): string =>
	status === 429 ? "Too many scans in a short time. Wait a minute, or continue without a scan." : status === 400 ? "Enter a full web address, for example https://example.com" : "The scan did not work. You can try again or continue without a scan.";

export const Scan = ({ onResult, onSkip, onBack }: Props) => {
	const [url, setUrl] = useState("");
	const [busy, setBusy] = useState(false);
	const [message, setMessage] = useState("");

	const run = async (e: React.FormEvent) => {
		e.preventDefault();
		if (busy) return;
		setMessage("");
		setBusy(true);
		try {
			const res = await fetch(api("scan"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: normalizeUrl(url) }), signal: AbortSignal.timeout(CLIENT_TIMEOUT_MS) });
			if (!res.ok) return setMessage(failure(res.status));
			const result = (await res.json()) as ScanResult;
			if (result.ok) onResult(result);
			else setMessage(`${result.error} You can try another address or continue without a scan.`);
		} catch {
			setMessage("Could not reach the scan service, or it took too long. You can continue without a scan and answer by hand.");
		} finally {
			setBusy(false);
		}
	};

	return (
		<section className="card">
			<h1>Your website address</h1>
			<p>We look only at the public pages of your site. We never ask for a password.</p>
			<form onSubmit={run} noValidate>
				<label>
					Web address
					<input type="text" inputMode="url" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="https://example.com" value={url} onChange={(e) => setUrl(e.target.value)} disabled={busy} autoFocus />
				</label>
				<button className="primary" type="submit" disabled={busy || url.trim() === ""}>
					{busy ? "Scanning..." : "Scan my site"}
				</button>
			</form>
			<p className="small" role="status" aria-live="polite">
				{busy ? "Reading your public pages. This can take up to 20 seconds." : message}
			</p>
			<div className="row">
				<button type="button" onClick={onBack} disabled={busy}>
					Back
				</button>
				<button type="button" onClick={onSkip} disabled={busy}>
					Continue without a scan
				</button>
			</div>
		</section>
	);
};
