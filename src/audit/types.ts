export type FetchedFile = { status: number; body: string; contentType: string };

export type FetchedPage = { url: string; status: number; headers: Record<string, string>; body: string; contentType: string };

// null means the fetch failed: the caller could not reach the file at all.
export type AuditFiles = {
	robots: FetchedFile | null;
	sitemap: FetchedFile | null;
	llms: FetchedFile | null;
	ard: FetchedFile | null;
	mcpCard: FetchedFile | null;
	mcpJson: FetchedFile | null;
};

export type AuditInput = {
	site: string;
	takenAt: string;
	home: FetchedPage | null;
	files: AuditFiles;
};

export type Group = "found" | "read" | "acted-on";

// optional: a missing extra that a small business does not need, shown without alarm.
// not-applicable: the kind of site is known from its structured data and the fact is not expected of that kind.
export type Status = "pass" | "fail" | "optional" | "could-not-check" | "not-applicable";

export type Finding = { id: string; group: Group; status: Status; text: string; evidence: string };

// fetchedAs is the host name the pages were read from (set by the fetch layer, which may try the www name).
export type AuditReport = { site: string; takenAt: string; findings: Finding[]; notChecked: string[]; fetchedAs?: string };
