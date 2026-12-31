import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

test("publishes only preview assets on the preview hostname", () => {
  const config = JSON.parse(readFileSync("wrangler.preview.jsonc", "utf8"));
  expect(config).toEqual({
    $schema: expect.any(String),
    name: "daymark-preview",
    compatibility_date: expect.any(String),
    workers_dev: false,
    preview_urls: false,
    assets: { directory: "./dist-preview", not_found_handling: "none" },
    routes: [{ pattern: "preview.daymark.lasers.app", custom_domain: true }],
  });
});

test("offers a distinct, unlisted install with no account or administration routes", async ({
  page,
  request,
}) => {
  const response = await page.goto("/");
  await expect(page).toHaveTitle("Daymark Preview");
  expect(response?.headers()["x-robots-tag"]).toContain("noindex");
  expect(response?.headers()["content-security-policy"]).toContain("connect-src 'self'");
  expect(response?.headers()["cache-control"]).toContain("no-transform");
  const manifestPath = "/manifest.webmanifest";
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", manifestPath);
  const manifest = await (await request.get(manifestPath)).json();
  expect(manifest).toMatchObject({
    name: "Daymark Preview",
    short_name: "DM Preview",
    id: "/daymark-preview",
    start_url: "/",
    scope: "/",
    display: "standalone",
  });
  for (const size of [192, 512]) {
    const icon = manifest.icons.find((item: { sizes: string }) => item.sizes === `${size}x${size}`);
    const image = await request.get(icon.src);
    expect(image.headers()["content-type"]).toContain("image/png");
    expect(await image.body()).not.toEqual(readFileSync(`public/icon-${size}.png`));
  }
  for (const path of ["/admin", "/api/admin/bootstrap", "/api/session", "/api/sync"]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
});

test("keeps test records on this device through an offline refresh", async ({ page, context }) => {
  const api: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) api.push(request.url());
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Preview" })).toBeVisible();
  await expect(page.getByRole("button", { name: /sign in/i })).toHaveCount(0);
  await page.getByRole("button", { name: "Add tracker", exact: true }).first().click();
  await page.getByLabel("Tracker name", { exact: true }).fill("Test routine");
  await page.getByRole("button", { name: "Save tracker" }).click();
  await expect(page.getByText("Test routine", { exact: true })).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("Test routine", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Preview" }).click();
  const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).slice(0, 12);
  await expect(page.getByText(`Preview build ${revision}`)).toBeInViewport();
  await expect(page.getByRole("button", { name: /sign in/i })).toHaveCount(0);
  expect(api).toEqual([]);
});
