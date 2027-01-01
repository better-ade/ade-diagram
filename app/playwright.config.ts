import { defineConfig, devices } from "@playwright/test";

// Uses the Chrome already on the machine; `.e2e.ts` keeps these out of the root vitest run.
export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  fullyParallel: true,
  timeout: 20_000,
  use: { baseURL: "http://localhost:4179", channel: "chrome", browserName: "chromium" },
  webServer: { command: "npm run build && npx vite preview --port 4179 --strictPort", port: 4179, reuseExistingServer: false },
  projects: [
    { name: "desktop", testMatch: "desktop.e2e.ts", use: { viewport: { width: 1400, height: 1000 } } },
    { name: "iphone", testMatch: "touch.e2e.ts", use: { ...devices["iPhone 15"], browserName: "chromium" } },
    { name: "android", testMatch: "touch.e2e.ts", use: { ...devices["Pixel 7"], browserName: "chromium" } },
  ],
});
