"use client";

import useSWR from "swr";
import { MAY_NAME, resolveMayDisplayName } from "@/lib/may/contracts";
import { fetcher } from "@/lib/utils";

type MayStatusNamePayload = {
  allowed?: boolean;
  displayName?: string | null;
};

/**
 * Lit le nom personnalisé de May depuis la clé SWR partagée `/api/may/status`.
 * Un seul appel dédupliqué pour l'accueil, les paramètres et les onglets liés.
 */
export function useMayDisplayName(): string {
  const { data } = useSWR<MayStatusNamePayload>("/api/may/status", fetcher, {
    dedupingInterval: 30_000,
    revalidateOnFocus: false,
  });
  return data?.displayName ? resolveMayDisplayName(data.displayName) : MAY_NAME;
}
