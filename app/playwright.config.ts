import { defineConfig, devices } from "@playwright/test";

// Uses the Chrome already on the machine; `.e2e.ts` keeps these out of the root vitest run.
const chrome = { browserName: "chromium", channel: "chrome" } as const;
export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  fullyParallel: true,
  timeout: 20_000,
  use: { baseURL: "http://localhost:4179" },
  webServer: { command: "npm run build && npx vite preview --port 4179 --strictPort", port: 4179, reuseExistingServer: false },
  projects: [
    { name: "desktop", testMatch: "desktop.e2e.ts", use: { ...chrome, viewport: { width: 1400, height: 1000 } } },
    { name: "embed", testMatch: "embed.e2e.ts", use: chrome },
    // Apple's engine, which ade-terminal uses on a Mac. Needs `npx playwright install webkit`, so it runs on request.
    ...(process.env["WEBKIT"] ? [{ name: "webkit", testMatch: ["embed.e2e.ts", "desktop.e2e.ts"], use: { browserName: "webkit" as const, viewport: { width: 1400, height: 1000 } } }] : []),
    { name: "iphone", testMatch: "touch.e2e.ts", use: { ...devices["iPhone 15"], ...chrome } },
    { name: "android", testMatch: "touch.e2e.ts", use: { ...devices["Pixel 7"], ...chrome } },
  ],
});
