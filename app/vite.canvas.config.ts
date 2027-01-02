import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

const copies = { "canvas.d.ts": "lib/canvas.d.ts", "THIRD-PARTY-NOTICES.txt": "public/THIRD-PARTY-NOTICES.txt" };

/** The installable canvas: one module with maxGraph inside, so the package itself needs nothing else. */
export default defineConfig({
  publicDir: false,
  build: {
    outDir: "../dist/canvas",
    emptyOutDir: true,
    lib: { entry: "src/canvas.ts", formats: ["es"], fileName: () => "canvas.js", cssFileName: "canvas" },
  },
  plugins: [{
    name: "package-files",
    generateBundle() {
      for (const [fileName, from] of Object.entries(copies)) {
        this.emitFile({ type: "asset", fileName, source: readFileSync(new URL(from, import.meta.url), "utf8") });
      }
    },
  }],
});
