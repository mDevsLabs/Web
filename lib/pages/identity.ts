// L'identifiant de session est `users.id`, parfois l'email quand l'id manque.
// Une page créée sous l'une de ces formes doit rester reconnue comme sienne —
// MAIS uniquement tant que la tolérance héritée est explicitement activée.
//
// Sans ce garde-fou, une adresse e-mail libérée puis réattribuée faisait
// reconnaître à son nouveau titulaire les pages de l'ancien.
import { legacyIdentityMatchEnabled } from "@/lib/auth/legacy-identity";

export function pageOwnerIds(userId: string, email?: string | null): string[] {
  const ids = new Set<string>();
  if (userId.trim()) {
    ids.add(userId);
  }
  if (legacyIdentityMatchEnabled() && email?.trim()) {
    ids.add(email);
  }
  return [...ids];
}

export function isPageAuthor(
  pageUserId: string,
  userId: string,
  email?: string | null
): boolean {
  return pageOwnerIds(userId, email).includes(pageUserId);
}
