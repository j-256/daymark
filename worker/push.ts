import { base64url, importJWK, SignJWT } from "jose";
import {
  DAY,
  DELIVERY_WINDOW,
  type DeliveryRule,
  MAX_RULES,
  type Schedule,
} from "../src/shared/push";
import { deliveryWindow, nextOccurrence } from "../src/shared/recurrence";
import { LIMITS, validDay } from "../src/shared/validation";
import { HttpError, json } from "./http";
import type { Env } from "./types";

const BATCH = 12;
const TIMEOUT = 8000;
const PROVIDERS = new Map([
  ["fcm.googleapis.com", /^\/(?:fcm|wp)\/send\/[\w:-]+$/],
  ["updates.push.services.mozilla.com", /^\/wpush\/v[12]\/[\w=-]+$/],
  ["web.push.apple.com", /^\/[\w=-]+$/],
]);

function provider(endpoint: string) {
  const url = new URL(endpoint);
  const windows = /^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname);
  return (
    url.protocol === "https:" &&
    !url.port &&
    !url.username &&
    !url.password &&
    !url.hash &&
    (windows
      ? url.pathname.startsWith("/w/")
      : !url.search && PROVIDERS.get(url.hostname)?.test(url.pathname))
  );
}

async function credentials(env: Env) {
  if (!env.VAPID_JWK)
    throw new HttpError(503, "push_disabled", "Notifications are not configured on this server.");
  const jwk = JSON.parse(env.VAPID_JWK);
  if (jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.d) throw new Error("Invalid push key");
  const key = await importJWK(jwk, "ES256");
  const raw = new Uint8Array(65);
  raw[0] = 4;
  raw.set(base64url.decode(jwk.x), 1);
  raw.set(base64url.decode(jwk.y), 33);
  return { key, publicKey: base64url.encode(raw) };
}

function validRule(input: unknown): input is DeliveryRule {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const { time, cadence, weekdays, start, interval } = input as Record<string, unknown>;
  if (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return false;
  const fields = Object.keys(input).length;
  if (cadence === "daily") return fields === 2;
  if (cadence === "weekdays")
    return (
      fields === 3 &&
      Array.isArray(weekdays) &&
      weekdays.length > 0 &&
      weekdays.length <= 7 &&
      weekdays.every((day) => Number.isInteger(day) && day >= 0 && day < 7) &&
      new Set(weekdays).size === weekdays.length
    );
  return (
    cadence === "interval" &&
    fields === 4 &&
    typeof interval === "number" &&
    Number.isInteger(interval) &&
    interval >= 1 &&
    interval <= LIMITS.intervalDays &&
    validDay(start) === start
  );
}

function validRules(rules: unknown): rules is DeliveryRule[] {
  return Array.isArray(rules) && rules.length <= MAX_RULES && rules.every(validRule);
}

function validZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || !zone || zone.length > 80) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export async function pushRoute(request: Request, env: Env) {
  const ip = request.headers.get("CF-Connecting-IP") ?? "local";
  if (!env.PUSH_LIMIT || !(await env.PUSH_LIMIT.limit({ key: ip })).success)
    throw new HttpError(429, "push_limit", "Too many notification changes. Try again in a minute.");
  if (request.method === "GET") return json({ publicKey: (await credentials(env)).publicKey });
  if (request.method !== "POST")
    throw new HttpError(405, "method_not_allowed", "Method not allowed");
  const { endpoint, timeZone, rules } = await request.json<Record<string, unknown>>();
  if (
    typeof endpoint !== "string" ||
    endpoint.length > 2048 ||
    !URL.canParse(endpoint) ||
    !provider(endpoint) ||
    !validRules(rules)
  )
    throw new HttpError(
      400,
      "invalid_schedule",
      "This push provider or schedule is not supported.",
    );
  // The unguessable subscription endpoint is the device capability, never a URL parameter or log field
  if (!rules.length) {
    await env.DB.prepare("DELETE FROM push_schedules WHERE endpoint = ?").bind(endpoint).run();
  } else {
    if (!validZone(timeZone))
      throw new HttpError(400, "invalid_zone", "Unsupported reminder time zone.");
    await credentials(env);
    const now = Date.now();
    const next = Math.min(...rules.map((rule) => nextOccurrence(rule, timeZone, now)));
    await env.DB.prepare(`INSERT INTO push_schedules (endpoint, revision, next_at, remaining)
      VALUES (?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET
      revision=excluded.revision, next_at=excluded.next_at, remaining=excluded.remaining`)
      .bind(endpoint, crypto.randomUUID(), next, JSON.stringify({ timeZone, rules }))
      .run();
  }
  return json({ ok: true });
}

interface ScheduleRow {
  endpoint: string;
  revision: string;
  next_at: number;
  remaining: string;
}

export async function deliverReminders(env: Env, now = Date.now()) {
  const started = performance.now();
  const report = {
    event: "push_delivery",
    requestId: crypto.randomUUID(),
    due: 0,
    accepted: 0,
    expired: 0,
    stale: 0,
    failed: 0,
    invalid: 0,
    limited: false,
  };
  try {
    const { results } = await env.DB.prepare(
      "SELECT * FROM push_schedules WHERE next_at <= ? ORDER BY next_at LIMIT ?",
    )
      .bind(now, BATCH + 1)
      .all<ScheduleRow>();
    if (!results.length) return;
    report.due = results.length;
    report.limited = results.length > BATCH;
    const { key, publicKey } = await credentials(env);
    const tokens = new Map<string, Promise<string>>();
    for (const row of results.slice(0, BATCH)) {
      const { endpoint, revision, next_at } = row;
      let window: ReturnType<typeof deliveryWindow> | undefined;
      try {
        const { timeZone, rules }: Schedule = JSON.parse(row.remaining);
        if (!validRules(rules) || !rules.length || !validZone(timeZone))
          throw new Error("Invalid stored schedule");
        window = deliveryWindow(
          rules.map((rule) => ({ rule })),
          timeZone,
          now,
          next_at,
        );
      } catch {
        // Defer unreadable schedules so they cannot block other devices on every tick
        report.invalid++;
      }
      // Claim this minute once even when cron invocations overlap or a device edits its schedule
      const claim = env.DB.prepare(
        "UPDATE push_schedules SET next_at=? WHERE endpoint=? AND revision=? AND next_at=?",
      ).bind(window?.next ?? now + DAY, endpoint, revision, next_at);
      if (!(await claim.run()).meta.changes || !window) continue;
      const last = window.latest;
      if (now - last >= DELIVERY_WINDOW) {
        report.stale++;
        continue;
      }
      try {
        if (!provider(endpoint)) throw new Error("Invalid provider");
        const audience = new URL(endpoint).origin;
        let token = tokens.get(audience);
        if (!token) {
          token = new SignJWT({})
            .setProtectedHeader({ typ: "JWT", alg: "ES256" })
            .setAudience(audience)
            .setSubject(env.APP_ORIGIN)
            .setExpirationTime("1h")
            .sign(key);
          tokens.set(audience, token);
        }
        // No payload: the service worker supplies the device's own lock-screen text
        const result = await fetch(endpoint, {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(TIMEOUT),
          headers: {
            Authorization: `vapid t=${await token}, k=${publicKey}`,
            TTL: String(Math.floor((DELIVERY_WINDOW - (now - last)) / 1000)),
          },
        });
        await result.body?.cancel();
        if (result.ok) report.accepted++;
        else if ([404, 410].includes(result.status)) {
          report.expired++;
          await env.DB.prepare("DELETE FROM push_schedules WHERE endpoint=? AND revision=?")
            .bind(endpoint, revision)
            .run();
        } else report.failed++;
      } catch {
        report.failed++;
      }
    }
  } catch {
    report.failed++;
    throw new Error("Could not process push schedules");
  } finally {
    if (report.due || report.failed) {
      const log = JSON.stringify({ ...report, elapsedMs: Math.round(performance.now() - started) });
      if (report.failed || report.invalid || report.limited) console.warn(log);
      else console.info(log);
    }
  }
}
