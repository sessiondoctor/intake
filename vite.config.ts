import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
	// VITE_BASE=/interview/ when a proxy serves the app under a path and strips it. Default "/" is unchanged.
	base: process.env.VITE_BASE || "/",
	plugins: [react()],
	server: {
		proxy: {
			"/event": "http://localhost:3000",
			"/submit": "http://localhost:3000",
			"/scan": "http://localhost:3000",
		},
	},
});
