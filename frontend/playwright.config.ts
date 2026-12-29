import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4173";
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  workers: 3,
  use: {
    baseURL,
    locale: "en-GB",
    viewport: { width: 360, height: 740 },
    hasTouch: true,
    serviceWorkers: "block",
  },
  webServer: {
    command: "npm run preview -- --host 127.0.0.1 --port 4173 --strictPort",
    url: baseURL,
  },
});
