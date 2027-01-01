import "server-only";

import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import {
  isAllowedDevPreviewRequest,
  isDevPreviewEnabled,
} from "@/lib/dev/preview";

/**
 * Autorise le mode Aperçu Dev pour CETTE requête.
 *
 * `proxy.ts` ne suffit pas : une route, une Server Action ou un appel direct
 * peut résoudre la session sans passer par le middleware. L'hôte, les en-têtes
 * proxy et le confinement réseau sont donc revérifiés ici.
 *
 * Hors contexte de requête (tâche de fond, CLI), `headers()` lève et l'aperçu
 * est refusé : aucune identité Max ne doit être fabriquée sans requête dont
 * l'origine locale est vérifiable.
 */
export async function isDevPreviewRequestAllowed(): Promise<boolean> {
  if (!isDevPreviewEnabled()) {
    return false;
  }
  try {
    const store = await headers();
    return isAllowedDevPreviewRequest({ headers: store });
  } catch (error) {
    unstable_rethrow(error);
    return false;
  }
}
