import { defineConfig, devices } from "@playwright/test";
import { ORIGIN, PORT } from "./tests/browser/origin";

const persistence = "--persist-to .wrangler/playwright";

export default defineConfig({
  testDir: "./tests/browser",
  fullyParallel: false,
  workers: 1,
  timeout: 45000,
  expect: { timeout: 10000 },
  reporter: "list",
  use: {
    baseURL: ORIGIN,
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
    viewport: { width: 390, height: 844 },
  },
  webServer: {
    command: [
      "npm run build",
      `npm run db:local -- ${persistence}`,
      `npx wrangler dev --config wrangler.local.jsonc --port ${PORT} --var APP_ORIGIN:${ORIGIN} ${persistence}`,
    ].join(" && "),
    url: `${ORIGIN}/api/config`,
    reuseExistingServer: false,
    timeout: 120000,
  },
});
