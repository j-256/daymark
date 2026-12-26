import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { ExtraEvent, Operation } from "./model";
import { identifier, ValidationError } from "./validation";

export const ERASE_PATH = "/api/sync/erase";
export const MAX_ERASE_TRACKERS = 100;
export interface Erasure {
  seq: number;
  digest: string;
}
export function trackerIds(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > MAX_ERASE_TRACKERS ||
    new Set(value).size !== value.length
  )
    throw new ValidationError("Invalid tracker selection");
  return value.map(identifier);
}

export function trackerOwner(op: Operation): string | undefined {
  if (op.kind === "tracker") return op.key;
  if (op.kind === "entry") return op.key.split("/", 1)[0];
  if (op.kind === "event") return (op.value as ExtraEvent).trackerId;
}

// Legacy identifiers can contain names, so keep only a workspace-specific fingerprint
export function trackerDigest(workspace: string, id: string): string {
  return bytesToHex(
    sha256(new TextEncoder().encode(JSON.stringify(["daymark/erase/v1", workspace, id]))),
  );
}
