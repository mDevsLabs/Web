import "server-only";

import { wrapUntrustedContent } from "@/lib/security/untrusted-content";
import { safeFetchText } from "@/lib/web/safe-fetch";

/**
 * Lecture web sécurisée utilisée par l'outil `read_url` du runtime May.
 */

const MAY_READ_URL_MAX_BYTES = 500_000;
const MAY_READ_URL_TIMEOUT_MS = 8000;
const MAY_READ_URL_MAX_CHARS = 6000;

export async function fetchReadableWebPage(
  url: string
): Promise<
  { content: string; finalUrl: string; ok: true } | { error: string; ok: false }
> {
  // Client HTTP durci : résolution DNS vérifiée puis épinglée (anti-rebinding),
  // redirections revalidées une par une (max 3), lecture en flux bornée à 500 Ko.
  const fetched = await safeFetchText(url, {
    allowedProtocols: ["http:", "https:"],
    headers: { "User-Agent": "mAI-May/1.0 (+https://mai.mdevslabs.com)" },
    maxBytes: MAY_READ_URL_MAX_BYTES,
    maxRedirects: 3,
    timeoutMs: MAY_READ_URL_TIMEOUT_MS,
  });
  if (!fetched.ok) {
    return {
      error: `Impossible de lire la page (${fetched.error}).`,
      ok: false,
    };
  }
  const cleaned = fetched.text
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAY_READ_URL_MAX_CHARS);
  return {
    content: wrapUntrustedContent(cleaned, MAY_READ_URL_MAX_CHARS + 200),
    finalUrl: fetched.finalUrl,
    ok: true,
  };
}
