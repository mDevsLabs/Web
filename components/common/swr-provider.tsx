"use client";

import "@/lib/security/zod-csp-init";
import { SWRConfig } from "swr";

/**
 * Configuration SWR globale de l'application.
 *
 * `revalidateOnFocus: false` — un simple retour d'onglet déclenchait une rafale
 * de requêtes Neon (projets = N+1, quizzly, flags…). La
 * fraîcheur est portée par les relèves lentes (> 5 min, au-delà de l'auto-suspend
 * Neon) et par les mutations explicites, pas par le focus.
 *
 * `revalidateOnMount: true` — on garde la relève au montage (navigation SPA).
 *
 * `dedupingInterval` / `errorRetryInterval` bornés — pas de rafale de
 * revalidations en cas d'erreur réseau. Les hooks qui ont besoin d'un réglage
 * spécifique le surchargent localement.
 */
export function SWRProvider({ children }: { children: React.ReactNode }) {
  return (
    <SWRConfig
      value={{
        revalidateOnFocus: false,
        revalidateOnMount: true,
        dedupingInterval: 60_000,
        errorRetryInterval: 30_000,
        shouldRetryOnError: (error) =>
          (error as { status?: number } | undefined)?.status !== 404,
      }}
    >
      {children}
    </SWRConfig>
  );
}
