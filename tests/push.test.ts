import { generateKeyPairSync } from "node:crypto";
import { jwtVerify } from "jose";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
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
  expect(options).toMatchObject({ redirect: "error", method: "POST" });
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
