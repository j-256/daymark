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
  ["fcm.googleapis.com", { name: "fcm", path: /^\/(?:fcm|wp)\/send\/[\w:-]+$/ }],
  ["updates.push.services.mozilla.com", { name: "mozilla", path: /^\/wpush\/v[12]\/[\w=-]+$/ }],
  ["web.push.apple.com", { name: "apple", path: /^\/[\w=-]+$/ }],
]);

function provider(endpoint: string) {
  if (!URL.canParse(endpoint)) return;
  const url = new URL(endpoint);
  if (url.protocol !== "https:" || url.port || url.username || url.password || url.hash) return;
  if (/^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname) && url.pathname.startsWith("/w/"))
    return "windows";
  const known = PROVIDERS.get(url.hostname);
  if (!url.search && known?.path.test(url.pathname)) return known.name;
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

export async function pushRoute(request: Request, env: Env, accountId: string) {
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
    !provider(endpoint) ||
    !validRules(rules)
  )
    throw new HttpError(
      400,
      "invalid_schedule",
      "This push provider or schedule is not supported.",
    );
  // Never put a subscription endpoint in a URL or log field
  if (!rules.length) {
    await env.DB.prepare("DELETE FROM push_schedules WHERE endpoint = ? AND account_id = ?")
      .bind(endpoint, accountId)
      .run();
  } else {
    if (!validZone(timeZone))
      throw new HttpError(400, "invalid_zone", "Unsupported reminder time zone.");
    await credentials(env);
    const now = Date.now();
    const next = Math.min(...rules.map((rule) => nextOccurrence(rule, timeZone, now)));
    const saved =
      await env.DB.prepare(`INSERT INTO push_schedules (endpoint, revision, next_at, remaining, account_id)
      SELECT ?, ?, ?, ?, id FROM "user" WHERE id = ? AND NOT COALESCE(banned, 0)
      ON CONFLICT(endpoint) DO UPDATE SET revision=excluded.revision,
        next_at=excluded.next_at, remaining=excluded.remaining, account_id=excluded.account_id
      WHERE push_schedules.account_id IS NULL OR push_schedules.account_id=excluded.account_id`)
        .bind(endpoint, crypto.randomUUID(), next, JSON.stringify({ timeZone, rules }), accountId)
        .run();
    if (!saved.meta.changes)
      throw new HttpError(
        409,
        "push_account",
        "This device cannot register reminders for this account.",
      );
  }
  return json({ ok: true });
}

interface ScheduleRow {
  endpoint: string;
  revision: string;
  next_at: number;
  remaining: string;
}

type Stage =
  | "select"
  | "credentials"
  | "schedule"
  | "claim"
  | "provider"
  | "sign"
  | "send"
  | "response"
  | "cleanup";

interface DeliveryIssue {
  stage: Stage;
  reason: string;
  provider?: string;
  status?: number;
  elapsedMs: number;
}

// Exceptions and provider bodies can contain the endpoint or credentials
function failureReason(error: unknown) {
  if (error instanceof HttpError && error.code === "push_disabled") return "push_disabled";
  if (error instanceof SyntaxError) return "invalid_json";
  if (error instanceof TypeError)
    return error.message.startsWith("Invalid redirect value")
      ? "invalid_redirect_mode"
      : "type_error";
  if (error instanceof Error) {
    if (error.name === "TimeoutError") return "timeout";
    if (error.name === "AbortError") return "aborted";
    if (/quota|exceeded|limit/i.test(error.message)) return "resource_limit";
  }
  return "exception";
}

function responseReason(status: number) {
  if (status >= 300 && status < 400) return "redirect";
  if (status === 401 || status === 403) return "authorization";
  if (status === 404 || status === 410) return "expired";
  if (status === 429) return "rate_limit";
  if (status >= 500) return "provider_error";
  return "rejected";
}

export async function deliverReminders(env: Env, now = Date.now()) {
  const started = performance.now();
  const issues: DeliveryIssue[] = [];
  let stage: Stage = "select";
  let stageStart = started;
  function enter(next: Stage) {
    stage = next;
    stageStart = performance.now();
  }
  function issue(reason: string, provider?: string, status?: number, at: Stage = stage) {
    issues.push({
      stage: at,
      reason,
      provider,
      status,
      elapsedMs: Math.round(performance.now() - stageStart),
    });
  }
  const report = {
    event: "push_delivery",
    requestId: crypto.randomUUID(),
    due: 0,
    accepted: 0,
    expired: 0,
    stale: 0,
    failed: 0,
    cleanupFailed: 0,
    invalid: 0,
    limited: false,
    issues,
  };
  try {
    const { results } = await env.DB.prepare(
      `SELECT p.* FROM push_schedules p JOIN "user" u ON u.id = p.account_id
       WHERE p.next_at <= ? AND NOT COALESCE(u.banned, 0) ORDER BY p.next_at LIMIT ?`,
    )
      .bind(now, BATCH + 1)
      .all<ScheduleRow>();
    if (!results.length) return;
    report.due = results.length;
    report.limited = results.length > BATCH;
    enter("credentials");
    const { key, publicKey } = await credentials(env);
    const tokens = new Map<string, string>();
    for (const row of results.slice(0, BATCH)) {
      const { endpoint, revision, next_at } = row;
      enter("schedule");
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
        issue("invalid_schedule");
      }
      // Claim this minute once even when cron invocations overlap or a device edits its schedule
      enter("claim");
      const claim = env.DB.prepare(
        `UPDATE push_schedules SET next_at=? WHERE endpoint=? AND revision=? AND next_at=?
         AND EXISTS (SELECT 1 FROM "user" WHERE id=push_schedules.account_id AND NOT COALESCE(banned, 0))`,
      ).bind(window?.next ?? now + DAY, endpoint, revision, next_at);
      if (!(await claim.run()).meta.changes || !window) continue;
      const last = window.latest;
      if (now - last >= DELIVERY_WINDOW) {
        report.stale++;
        continue;
      }
      enter("provider");
      const service = provider(endpoint);
      if (!service) {
        issue("unsupported_provider");
        report.failed++;
        continue;
      }
      let status: number | undefined;
      try {
        enter("sign");
        const audience = new URL(endpoint).origin;
        let token = tokens.get(audience);
        if (!token) {
          token = await new SignJWT({})
            .setProtectedHeader({ typ: "JWT", alg: "ES256" })
            .setAudience(audience)
            .setSubject(env.APP_ORIGIN)
            .setExpirationTime("1h")
            .sign(key);
          tokens.set(audience, token);
        }
        // No payload: the service worker supplies the device's own lock-screen text
        enter("send");
        const result = await fetch(endpoint, {
          method: "POST",
          redirect: "manual",
          signal: AbortSignal.timeout(TIMEOUT),
          headers: {
            Authorization: `vapid t=${token}, k=${publicKey}`,
            TTL: String(Math.floor((DELIVERY_WINDOW - (now - last)) / 1000)),
          },
        });
        status = result.status;
        if (result.ok) report.accepted++;
        else {
          const reason = responseReason(status);
          issue(reason, service, status, "response");
          if (reason === "expired") report.expired++;
          else report.failed++;
        }
        enter("cleanup");
        await result.body?.cancel();
        if (status === 404 || status === 410) {
          await env.DB.prepare("DELETE FROM push_schedules WHERE endpoint=? AND revision=?")
            .bind(endpoint, revision)
            .run();
        }
      } catch (error) {
        issue(failureReason(error), service, status);
        if (status === undefined) report.failed++;
        else report.cleanupFailed++;
      }
    }
  } catch (error) {
    issue(failureReason(error));
    report.failed++;
    throw new Error("Could not process push schedules");
  } finally {
    if (report.due || report.failed) {
      const log = JSON.stringify({ ...report, elapsedMs: Math.round(performance.now() - started) });
      if (report.failed || report.cleanupFailed || report.invalid || report.limited)
        console.warn(log);
      else console.info(log);
    }
  }
}
