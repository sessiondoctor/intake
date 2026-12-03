import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
	plugins: [react()],
	server: {
		proxy: {
			"/event": "http://localhost:3000",
			"/submit": "http://localhost:3000",
			"/scan": "http://localhost:3000",
		},
	},
});
