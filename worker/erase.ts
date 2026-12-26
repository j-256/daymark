import { trackerDigest, trackerIds } from "../src/shared/erasure";
import { HttpError, json, readJson } from "./http";
import type { Env } from "./types";

// Ordinary operation IDs are validated UUIDs, so markers can share their unique index and cursor
export const MARKER_PREFIX = "erased/";
const ownerKey = `CASE json_extract(content, '$.kind')
  WHEN 'tracker' THEN json_extract(content, '$.key')
  WHEN 'entry' THEN substr(json_extract(content, '$.key'), 1, instr(json_extract(content, '$.key'), '/') - 1)
  WHEN 'event' THEN json_extract(content, '$.value.trackerId') END`;

export async function erase(request: Request, env: Env, owner: string, requestId: string) {
  if (request.method !== "POST")
    throw new HttpError(405, "method_not_allowed", "Method not allowed");
  const body = await readJson(request);
  const ids = trackerIds(body.trackerIds);
  const cursor = body.cursor;
  if (
    Object.keys(body).length !== 2 ||
    typeof cursor !== "number" ||
    !Number.isSafeInteger(cursor) ||
    cursor < 1
  )
    throw new HttpError(400, "invalid_cursor", "Invalid review cursor");
  const selected = JSON.stringify(ids);
  const digests = JSON.stringify(ids.map((id) => trackerDigest(owner, id)));
  // A failed review must abort the transaction, even if the subsequent DELETE would match rows
  const markers = env.DB.prepare(`
    WITH selected AS (SELECT value AS id FROM json_each(?2)),
    events AS (
      SELECT json_extract(content, '$.key') AS event, json_extract(content, '$.value.trackerId') AS tracker
      FROM operations WHERE owner = ?1 AND json_extract(content, '$.kind') = 'event'
    )
    INSERT INTO operations(owner, op_id, content)
    SELECT ?1, ?5 || value, json_object('erased', value)
    FROM json_each(CASE WHEN
      (SELECT max(seq) FROM operations WHERE owner = ?1) = ?3
      AND (SELECT count(DISTINCT json_extract(content, '$.key')) FROM operations WHERE owner = ?1
        AND json_extract(content, '$.kind') = 'tracker' AND json_extract(content, '$.key') IN selected) = json_array_length(?2)
      AND NOT EXISTS (SELECT event FROM events GROUP BY event
        HAVING max(tracker IN selected) = 1 AND min(tracker IN selected) = 0)
    THEN ?4 ELSE '$stale_review' END)
  `).bind(owner, selected, cursor, digests, MARKER_PREFIX);
  const remove = env.DB.prepare(`DELETE FROM operations WHERE owner = ?1
    AND ${ownerKey} IN (SELECT value FROM json_each(?2))`).bind(owner, selected);
  try {
    const result = await env.DB.batch([markers, remove]);
    console.info(
      JSON.stringify({
        event: "tracker_erasure",
        requestId,
        trackers: ids.length,
        rowsRead: result.reduce((n, r) => n + r.meta.rows_read, 0),
        rowsWritten: result.reduce((n, r) => n + r.meta.rows_written, 0),
      }),
    );
    return json({ erased: ids.length });
  } catch (error) {
    if (error instanceof Error && /constraint|malformed JSON/i.test(error.message))
      throw new HttpError(
        409,
        "review_changed",
        "History changed. Sync and review the selection again.",
      );
    throw error;
  }
}
