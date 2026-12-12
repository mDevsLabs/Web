import { createHash } from "node:crypto";

/**
 * Masque toute adresse e-mail historique présente dans `chat.userId` ou
 * `ProjectMember.userId` avant exposition au client dans un espace projet
 * partagé.
 *
 * Un identifiant canonique opaque est renvoyé tel quel ; une adresse e-mail
 * est remplacée par un jeton opaque déterministe (`legacy:<hex>`) afin de
 * préserver la corrélation locale sans jamais fuiter l'adresse personnelle.
 */
export function sanitizePublicOwnerId(rawUserId: string): string {
  const trimmed = String(rawUserId ?? "").trim();
  if (!trimmed) {
    return "";
  }
  if (trimmed.includes("@")) {
    const digest = createHash("sha256")
      .update(trimmed.toLowerCase())
      .digest("hex")
      .slice(0, 16);
    return `legacy:${digest}`;
  }
  return trimmed;
}

export function classifyOwnerVariant(
  rawUserId: string
): "canonical" | "legacy_email" {
  return String(rawUserId ?? "").includes("@") ? "legacy_email" : "canonical";
}
