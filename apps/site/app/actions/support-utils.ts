// Types, limites, sniffing et transitions du support : RÉEXPORTÉS du module
// partagé du dépôt. Les deux copies avaient divergé (listes MIME et extension
// différentes — `BUG-H03` existait en double) ; une seule règle fait foi.
export * from "../../../../lib/support/types";

/** URL de téléchargement propre au proxy de l'app Site. */
export function buildSupportDownloadUrl(attachmentId: string): string {
  return `/api/support/download?id=${encodeURIComponent(attachmentId)}`;
}

// Administration : allowlist d'environnement, jamais une adresse personnelle
// dans le code (une compromission de la boîte devenait un droit d'admin).
// Fail-closed : allowlist vide = personne n'est administrateur.
function parseAdminEmails(): string[] {
  const raw = [process.env.MAI_ADMIN_EMAILS, process.env.ADMIN_EMAILS]
    .filter(Boolean)
    .join(",");
  return raw
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminUser(email?: string | null): boolean {
  const clean = (email ?? "").trim().toLowerCase();
  if (!clean) return false;
  return parseAdminEmails().includes(clean);
}

/** Boîte de notification d'administration ; `null` saute l'envoi. */
export function getSupportAdminEmail(): string | null {
  const explicit = process.env.SUPPORT_ADMIN_EMAIL?.trim();
  if (explicit) return explicit;
  return parseAdminEmails()[0] ?? null;
}
