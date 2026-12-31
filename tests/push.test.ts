import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { jwtVerify } from "jose";
import { convertV4MiniflareOptions, Miniflare, Response as WorkerResponse } from "miniflare";
import { build } from "vite";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { DAY, MAX_RULES, MINUTE } from "../src/shared/push";
import worker from "../worker/index";
import { deliverReminders } from "../worker/push";
import type { Env } from "../worker/types";
import { applyMigrations } from "./helpers/migrations";

const origin = "https://example.org";
const endpoint = "https://fcm.googleapis.com/fcm/send/example:token";
const now = Math.ceil(Date.now() / MINUTE) * MINUTE + MINUTE;
const daily = { cadence: "daily", time: new Date(now).toISOString().slice(11, 16) };
const subscription = { endpoint, timeZone: "UTC", rules: [daily] };
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
let runtime: Miniflare;
let env: Env;

beforeAll(async () => {
  runtime = new Miniflare(
    convertV4MiniflareOptions({
      name: "push-tests",
      modules: true,
      script: 'export default {fetch(){return new Response("ok")}}',
      d1Databases: ["DB"],
      compatibilityDate: "2026-10-24",
    }),
  );
  const DB = (await runtime.getD1Database("DB")) as unknown as D1Database;
  await applyMigrations(DB);
  env = {
    DB,
    APP_ORIGIN: origin,
    PUSH_LIMIT: { limit: async () => ({ success: true }) },
    VAPID_JWK: JSON.stringify(privateKey.export({ format: "jwk" })),
  } as unknown as Env;
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await env.DB.prepare("DELETE FROM push_schedules").run();
});
afterAll(async () => {
  await runtime.dispose();
});

const request = (body?: unknown, source = origin, bindings = env) =>
  worker.fetch(
    new Request(`${origin}/api/push`, {
      headers: { Origin: source, "Content-Type": "application/json" },
      method: body ? "POST" : "GET",
      body: JSON.stringify(body),
    }),
    bindings,
    {} as ExecutionContext,
  );

it("returns only the public VAPID key and limits anonymous schedule writes", async () => {
  const { x, y } = publicKey.export({ format: "jwk" });
  expect(await (await request()).json()).toEqual({
    publicKey: Buffer.concat([
      Buffer.from([4]),
      Buffer.from(x as string, "base64url"),
      Buffer.from(y as string, "base64url"),
    ]).toString("base64url"),
  });
  expect((await request(undefined, origin, { ...env, VAPID_JWK: undefined })).status).toBe(503);
  expect((await request(subscription, "https://example.net")).status).toBe(403);
  expect(
    (
      await request(subscription, origin, {
        ...env,
        PUSH_LIMIT: { limit: async () => ({ success: false }) },
      })
    ).status,
  ).toBe(429);
  for (const invalid of [
    "http://localhost/",
    endpoint.replace(".com", ".com.invalid"),
    "https://web.push.apple.com@localhost/a",
    "https://fcm.googleapis.com/other",
    "https://fcm.googleapis.com:8443/fcm/send/test",
  ])
    expect((await request({ ...subscription, endpoint: invalid })).status).toBe(400);
  for (const rules of [
    [{ ...daily, time: "24:00" }],
    [{ ...daily, name: "private" }],
    [{ ...daily, cadence: "weekdays", weekdays: [] }],
    [{ ...daily, cadence: "weekdays", weekdays: [7] }],
    [{ ...daily, cadence: "interval", start: "2026-02-30", interval: 5 }],
    [{ ...daily, cadence: "interval", start: "2026-02-28", interval: 0 }],
    Array(MAX_RULES + 1).fill(daily),
    [now],
  ])
    expect((await request({ ...subscription, rules })).status).toBe(400);
  expect((await request({ ...subscription, timeZone: "Unknown/Zone" })).status).toBe(400);
});

it("claims due instants once, authenticates the empty push and cancels future sends", async () => {
  const send = vi.fn(
    async (_url: string, _options: RequestInit) => new Response(null, { status: 201 }),
  );
  vi.stubGlobal("fetch", send);
  expect((await request(subscription)).status).toBe(200);
  await deliverReminders(env, now - 1);
  expect(send).not.toHaveBeenCalled();
  await Promise.all([deliverReminders(env, now), deliverReminders(env, now)]);
  expect(send).toHaveBeenCalledTimes(1);
  const [url, options] = send.mock.calls[0];
  expect(url).toBe(endpoint);
  expect(options).toMatchObject({ redirect: "manual", method: "POST" });
  expect(options.body).toBeUndefined();
  const headers = new Headers(options.headers);
  const token = headers.get("Authorization")?.match(/^vapid t=([^,]+), k=/)?.[1];
  expect(
    (await jwtVerify(token as string, publicKey, { audience: new URL(endpoint).origin })).payload
      .sub,
  ).toBe(origin);
  expect((await request({ endpoint, rules: [] })).status).toBe(200);
  await deliverReminders(env, now + DAY);
  expect(send).toHaveBeenCalledTimes(1);
});

it("skips stale alerts and prunes expired subscriptions", async () => {
  const send = vi.fn(async () => new Response(null, { status: 410 }));
  vi.stubGlobal("fetch", send);
  await request(subscription);
  await deliverReminders(env, now + 10 * MINUTE);
  expect(send).not.toHaveBeenCalled();
  await deliverReminders(env, now + DAY);
  await deliverReminders(env, now + 2 * DAY);
  expect(send).toHaveBeenCalledTimes(1);
});

it("continues dispatching and advances D1 a year after a single registration", async () => {
  const send = vi.fn(async () => new Response(null, { status: 201 }));
  vi.stubGlobal("fetch", send);
  expect((await request(subscription)).status).toBe(200);
  for (const days of [0, 91, 365, 366]) {
    const at = now + days * DAY;
    await deliverReminders(env, at);
    const row = await env.DB.prepare("SELECT next_at FROM push_schedules").first();
    expect(row?.next_at).toBe(at + DAY);
  }
  expect(send).toHaveBeenCalledTimes(4);
});

it("isolates unreadable schedules and reports failures without subscription addresses", async () => {
  const send = vi.fn(async () => new Response(null, { status: 201 }));
  vi.stubGlobal("fetch", send);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    await env.DB.prepare(
      "INSERT INTO push_schedules (endpoint, revision, next_at, remaining) VALUES (?, ?, ?, ?)",
    )
      .bind(`${endpoint}-invalid`, "test", now - MINUTE, "[]")
      .run();
    await request(subscription);
    await deliverReminders(env, now);
    expect(send).toHaveBeenCalledTimes(1);
    const report = warn.mock.calls[0][0];
    expect(JSON.parse(report)).toMatchObject({
      event: "push_delivery",
      invalid: 1,
      accepted: 1,
      requestId: expect.any(String),
      elapsedMs: expect.any(Number),
    });
    expect(report).not.toContain(endpoint);
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS due FROM push_schedules WHERE next_at <= ?")
        .bind(now + MINUTE)
        .first("due"),
    ).toBe(0);
  } finally {
    warn.mockRestore();
  }
});

it("sends inside the configured Worker runtime without following provider redirects", async () => {
  const config = JSON.parse(readFileSync("wrangler.local.jsonc", "utf8"));
  const bundle = await build({
    configFile: false,
    logLevel: "silent",
    build: {
      write: false,
      lib: { entry: "worker/push.ts", formats: ["iife"], name: "Push" },
    },
  });
  const output = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!("output" in output) || output.output[0].type !== "chunk") throw new Error("No Worker");
  const calls: string[] = [];
  const instance = new Miniflare(
    convertV4MiniflareOptions({
      name: "push-runtime",
      modules: true,
      compatibilityDate: config.compatibility_date,
      compatibilityFlags: config.compatibility_flags,
      bindings: { APP_ORIGIN: origin, VAPID_JWK: env.VAPID_JWK as string },
      d1Databases: ["DB"],
      script: `${output.output[0].code}
      export default { async fetch(request, env) {
        let report;
        console.warn = console.info = value => { report = JSON.parse(value) };
        await Push.deliverReminders(env, ${now});
        return Response.json(report);
      }}`,
      outboundService: async (request) => {
        calls.push(request.url);
        if (request.url === endpoint) return new WorkerResponse(null, { status: 201 });
        return new WorkerResponse(null, {
          status: 307,
          headers: { Location: "https://redirect.invalid/" },
        });
      },
    }),
  );
  try {
    const DB = (await instance.getD1Database("DB")) as unknown as D1Database;
    await applyMigrations(DB);
    await request(subscription, origin, { ...env, DB });
    const second = `${endpoint}-redirect`;
    await request({ ...subscription, endpoint: second }, origin, { ...env, DB });
    const response = await instance.dispatchFetch("https://test.invalid/");
    const report = await response.json();
    expect(calls.sort()).toEqual([endpoint, second]);
    expect(report).toMatchObject({
      failed: 1,
      accepted: 1,
      issues: [{ stage: "response", provider: "fcm", status: 307, reason: "redirect" }],
    });
  } finally {
    await instance.dispose();
  }
});

it("distinguishes provider failures, timeouts, and request errors without recording private values", async () => {
  const secret = "private-canary";
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const send = vi
    .fn()
    .mockResolvedValueOnce(new Response(secret, { status: 403, headers: { "x-error": secret } }))
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockRejectedValueOnce(new DOMException(secret, "TimeoutError"))
    .mockRejectedValueOnce(new TypeError(`Invalid redirect value. ${secret}`))
    .mockRejectedValueOnce(new Error(`${secret} ${endpoint}`));
  vi.stubGlobal("fetch", send);
  try {
    for (let i = 0; i < 5; i++) await request({ ...subscription, endpoint: `${endpoint}-${i}` });
    await deliverReminders(env, now);
    expect(warn).toHaveBeenCalledTimes(1);
    const log = warn.mock.calls[0][0];
    expect(log).not.toContain(secret);
    expect(log).not.toContain(endpoint);
    expect(log).not.toContain("Authorization");
    expect(JSON.parse(log)).toMatchObject({
      event: "push_delivery",
      requestId: expect.any(String),
      failed: 5,
      accepted: 0,
      issues: [
        {
          stage: "response",
          provider: "fcm",
          status: 403,
          reason: "authorization",
          elapsedMs: expect.any(Number),
        },
        { stage: "response", provider: "fcm", status: 429, reason: "rate_limit" },
        { stage: "send", provider: "fcm", reason: "timeout" },
        { stage: "send", provider: "fcm", reason: "invalid_redirect_mode" },
        { stage: "send", provider: "fcm", reason: "exception" },
      ],
    });
  } finally {
    warn.mockRestore();
  }
});

it("identifies a credential failure before claiming any schedules", async () => {
  await request(subscription);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    await expect(deliverReminders({ ...env, VAPID_JWK: "private-canary" }, now)).rejects.toThrow(
      "Could not process push schedules",
    );
    const log = warn.mock.calls[0][0];
    expect(log).not.toContain("private-canary");
    expect(JSON.parse(log)).toMatchObject({
      failed: 1,
      issues: [{ stage: "credentials", reason: "invalid_json" }],
    });
    expect(await env.DB.prepare("SELECT next_at FROM push_schedules").first("next_at")).toBe(now);
  } finally {
    warn.mockRestore();
  }
});

it("preserves the provider outcome when response cleanup fails", async () => {
  const response = new Response("accepted", { status: 201 });
  const body = response.body;
  if (!body) throw new Error("Missing response body");
  vi.spyOn(body, "cancel").mockRejectedValue(new Error("private-canary"));
  vi.stubGlobal("fetch", async () => response);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    await request(subscription);
    await deliverReminders(env, now);
    const log = warn.mock.calls[0][0];
    expect(log).not.toContain("private-canary");
    expect(JSON.parse(log)).toMatchObject({
      accepted: 1,
      failed: 0,
      cleanupFailed: 1,
      issues: [{ stage: "cleanup", provider: "fcm", status: 201, reason: "exception" }],
    });
  } finally {
    warn.mockRestore();
  }
});
