import { cheminSansBasePath } from "@/lib/security/proxy-policy";

/**
 * Politique pure (client-safe & proxy-safe) des liens publics lecture seule de
 * conversations (`/c/<jeton>`).
 *
 * - Calquée sur `lib/pages/public-policy.ts`.
 * - Filtre strictement les messages publics : conserve uniquement les parties
 *   textuelles `user`/`assistant`, exclut tout message système, appel d'outil
 *   interne, pièce jointe privée ou métadonnée de compte.
 */

export const PUBLIC_CHAT_TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;
const PUBLIC_CHAT_PATH_RE = /^\/c\/([A-Za-z0-9_-]{32,64})\/?$/;

export function estChatPublic(pathname: string, base = ""): boolean {
  const clean = cheminSansBasePath(pathname, base);
  if (clean.includes("..") || clean.includes("%")) {
    return false;
  }
  return PUBLIC_CHAT_PATH_RE.test(clean);
}

export type PublicChatMessage = {
  createdAt: string;
  id: string;
  role: "assistant" | "user";
  text: string;
};

export function sanitizePublicChatMessages(
  rows: readonly {
    createdAt: Date | string;
    id: string;
    parts: unknown;
    role: string;
  }[]
): PublicChatMessage[] {
  const output: PublicChatMessage[] = [];

  for (const row of rows) {
    if (row.role !== "user" && row.role !== "assistant") {
      continue;
    }
    const parts = Array.isArray(row.parts) ? row.parts : [];
    const textChunks: string[] = [];

    for (const part of parts) {
      if (
        part &&
        typeof part === "object" &&
        (part as { type?: unknown }).type === "text" &&
        typeof (part as { text?: unknown }).text === "string"
      ) {
        const chunk = (part as { text: string }).text.trim();
        if (chunk) {
          textChunks.push(chunk);
        }
      }
      // Pièces jointes privées (`file`), appels/résultats d'outils (`tool-*`),
      // et raisonnements internes sont volontairement exclus du rendu public.
    }

    const combined = textChunks.join("\n\n").trim();
    if (!combined) {
      continue;
    }

    output.push({
      createdAt:
        row.createdAt instanceof Date
          ? row.createdAt.toISOString()
          : String(row.createdAt),
      id: row.id,
      role: row.role,
      text: combined,
    });
  }

  return output;
}
