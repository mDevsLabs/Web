import "server-only";

import { readCapped } from "../bounded-http";

const UPSTREAM_JSON_MAX_BYTES = 1_500_000;
const UPSTREAM_HTML_MAX_BYTES = 1_500_000;

export async function readUpstreamJson<T = unknown>(
  response: Response
): Promise<T | null> {
  const text = await readCapped(response, UPSTREAM_JSON_MAX_BYTES);
  if (text === null) {
    return null;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export async function readUpstreamText(
  response: Response
): Promise<string | null> {
  return readCapped(response, UPSTREAM_HTML_MAX_BYTES);
}

/** Valide un protocole RÉEL, pas un préfixe (`httpjavascript:` est refusé). */
export function isHttpUrl(raw: string): boolean {
  if (!/^https?:\/\//i.test(raw)) {
    return false;
  }
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}
