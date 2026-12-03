// Pure: the address of a server route when the app is served under a base path (Vite BASE_URL, "/" or "/interview/").
export const apiUrl = (base: string | undefined, path: string): string => {
	const b = base === undefined || base === "" ? "/" : base.endsWith("/") ? base : `${base}/`;
	return `${b}${path.replace(/^\/+/, "")}`;
};

// The base this build was made with. Bun (tests, server) has no BASE_URL, so it is "/".
export const api = (path: string): string => apiUrl(import.meta.env.BASE_URL, path);
