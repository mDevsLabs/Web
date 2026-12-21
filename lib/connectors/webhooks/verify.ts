import "server-only";

import { createHmac } from "node:crypto";
import { timingSafeCompare } from "@/lib/security/timing";

/**
 * Vérification cryptographique fail-closed des webhooks connecteurs
 * (GitHub `X-Hub-Signature-256`, Vercel `x-vercel-signature`).
 */

export function verifyGitHubWebhookSignature(params: {
  rawBody: string;
  signatureHeader: string | null;
}): boolean {
  const secret = process.env.GITHUB_WEBHOOK_SECRET?.trim();
  if (!(secret && params.signatureHeader)) {
    return false;
  }
  if (!params.signatureHeader.startsWith("sha256=")) {
    return false;
  }
  const provided = params.signatureHeader.slice("sha256=".length);
  const expected = createHmac("sha256", secret)
    .update(params.rawBody, "utf8")
    .digest("hex");
  return timingSafeCompare(provided, expected);
}

export function verifyVercelWebhookSignature(params: {
  rawBody: string;
  signatureHeader: string | null;
}): boolean {
  const secret = process.env.VERCEL_WEBHOOK_SECRET?.trim();
  if (!(secret && params.signatureHeader)) {
    return false;
  }
  const expected = createHmac("sha1", secret)
    .update(params.rawBody, "utf8")
    .digest("hex");
  return timingSafeCompare(params.signatureHeader.trim(), expected);
}
