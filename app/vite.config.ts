import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  // maxGraph is large; the app is one local page, so one file is fine.
  build: { chunkSizeWarningLimit: 1000 },
});
