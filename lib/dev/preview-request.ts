import "server-only";

import { headers } from "next/headers";
import {
  isAllowedDevPreviewHost,
  isDevPreviewEnabled,
} from "@/lib/dev/preview";

/**
 * Autorise le mode Aperçu Dev pour CETTE requête.
 *
 * `proxy.ts` ne suffit pas : une route, une Server Action ou un appel direct
 * peut résoudre la session sans passer par le middleware. L'hôte est donc
 * revérifié au moment où l'utilisateur de démonstration serait accordé.
 *
 * Hors contexte de requête (tâche de fond, CLI), `headers()` lève et l'aperçu
 * est refusé : aucune identité Max ne doit être fabriquée sans requête dont
 * l'hôte est vérifiable.
 */
export async function isDevPreviewRequestAllowed(): Promise<boolean> {
  if (!isDevPreviewEnabled()) {
    return false;
  }
  try {
    const store = await headers();
    const host = store.get("host") ?? store.get("x-forwarded-host") ?? "";
    return isAllowedDevPreviewHost(host);
  } catch {
    return false;
  }
}
