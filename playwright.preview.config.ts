import { defineConfig } from "@playwright/test";
import defaults from "./playwright.config";

const port = 5195;
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  ...defaults,
  testDir: "./tests/preview",
  use: { ...defaults.use, baseURL },
  webServer: {
    command: `npm run build:preview && wrangler dev --config wrangler.preview.jsonc --port ${port}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120000,
  },
});
