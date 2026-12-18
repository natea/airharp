import { defineConfig } from "vite";

// GitHub Pages serves the built site from /airharp/; local development stays at /.
export default defineConfig(({ command }) => ({ base: command === "build" ? "/airharp/" : "/" }));
