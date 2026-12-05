"use client";

import { useCallback, useEffect } from "react";
import useSWR, { mutate, type SWRConfiguration } from "swr";
import { getTierImageDailyLimit, getTierSpeechLimit } from "@/lib/constants";
import { fetcher } from "@/lib/utils";

export const SETTINGS_SWR_KEY = "/api/settings";
const SETTINGS_FORCE_URL = "/api/settings?force=true";

export type UserSettings = {
  username: string;
  email: string;
  phone?: string;
  tier: string;
  avatarUrl?: string;
  newsletter?: boolean;
  notify_limits?: boolean;
};

export type AIUsageData = {
  tokensUsed: number;
  limit: number;
  resetAt?: string;
  tier: string;
};

export type SpeechUsageData = {
  tokensUsed: number;
  limit: number;
  requestsCount?: number;
  resetAt?: string;
  tier: string;
};

export type ImagesUsageData = {
  usedToday: number;
  dailyLimit: number;
  resetAt?: string;
  plan: string;
};

export type CloudUsageData = {
  bytesUsed: number;
  bytesLimit: number;
  filesCount: number;
  percentUsed: number;
  overLimit: boolean;
  tier: string;
};

export type SettingsPayload = {
  aiUsage?: AIUsageData | null;
  cloudUsage?: CloudUsageData | null;
  imagesUsage?: ImagesUsageData | null;
  speechUsage?: SpeechUsageData | null;
  user?: UserSettings | null;
};

export type ResolvedSpeechUsage = {
  limit: number;
  plan: string;
  requestsCount: number;
  resetAt?: string;
  tokensUsed: number;
};

export function resolveSpeechUsage(
  data?: SettingsPayload | null
): ResolvedSpeechUsage {
  const speechUsage = data?.speechUsage ?? null;
  const plan = speechUsage?.tier || data?.user?.tier || "Free";
  const rawLimit = speechUsage?.limit ?? (speechUsage as any)?.weeklyLimit;
  const limit =
    typeof rawLimit === "number" && Number.isFinite(rawLimit) && rawLimit > 0
      ? rawLimit
      : getTierSpeechLimit(plan);
  const tokensUsed =
    typeof speechUsage?.tokensUsed === "number" &&
    Number.isFinite(speechUsage.tokensUsed)
      ? speechUsage.tokensUsed
      : 0;
  const requestsCount =
    typeof speechUsage?.requestsCount === "number" &&
    Number.isFinite(speechUsage.requestsCount)
      ? speechUsage.requestsCount
      : 0;

  return {
    limit,
    plan,
    requestsCount,
    resetAt: speechUsage?.resetAt,
    tokensUsed,
  };
}

export type ResolvedImagesUsage = {
  dailyLimit: number;
  plan: string;
  resetAt?: string;
  usedToday: number;
};

// Résolution centralisée du quota d'images : source unique utilisée par la
// page Images ET les paramètres (Consommation & Forfait) pour garantir un
// affichage identique. Fallback sur la limite du tier si l'API ne répond pas.
export function resolveImagesUsage(
  data?: SettingsPayload | null
): ResolvedImagesUsage {
  const imagesUsage = data?.imagesUsage ?? null;
  const plan = imagesUsage?.plan || data?.user?.tier || "Free";
  const dailyLimit =
    typeof imagesUsage?.dailyLimit === "number" &&
    Number.isFinite(imagesUsage.dailyLimit) &&
    imagesUsage.dailyLimit > 0
      ? imagesUsage.dailyLimit
      : getTierImageDailyLimit(plan);
  const usedToday =
    typeof imagesUsage?.usedToday === "number" &&
    Number.isFinite(imagesUsage.usedToday)
      ? Math.max(0, imagesUsage.usedToday)
      : 0;

  return {
    dailyLimit,
    plan,
    resetAt: imagesUsage?.resetAt,
    usedToday,
  };
}

let inFlightMountRefresh: Promise<SettingsPayload | undefined> | null = null;
let lastMountRefreshAt = 0;
const MOUNT_COALESCE_WINDOW_MS = 500;

/**
 * Revalide `/api/settings` en contournant le cache serveur (`?force=true`)
 * et le `dedupingInterval` SWR côté client.
 *
 * `coalesce: true` déduplique les montages/focus simultanés (ex. lorsque
 * `CreationWorkspace` monte `ImageWorkspace` et `AudioWorkspace` ensemble),
 * tandis qu'une mutation explicite (`coalesce: false`) lance toujours un appel
 * frais pour refléter immédiatement la nouvelle consommation.
 */
export function refreshSettingsForce(options?: {
  coalesce?: boolean;
  windowMs?: number;
}): Promise<SettingsPayload | undefined> {
  const coalesce = options?.coalesce ?? false;
  const windowMs = options?.windowMs ?? 0;
  const now = Date.now();
  if (coalesce) {
    if (inFlightMountRefresh) {
      return inFlightMountRefresh;
    }
    if (windowMs > 0 && now - lastMountRefreshAt < windowMs) {
      return Promise.resolve(undefined);
    }
  }

  const request = mutate<SettingsPayload>(
    SETTINGS_SWR_KEY,
    () => fetcher(SETTINGS_FORCE_URL) as Promise<SettingsPayload>,
    { revalidate: false }
  )
    .then((fresh) => {
      if (fresh) {
        lastMountRefreshAt = Date.now();
      }
      return fresh;
    })
    .catch(() => undefined)
    .finally(() => {
      if (inFlightMountRefresh === request) {
        inFlightMountRefresh = null;
      }
    });

  if (coalesce) {
    inFlightMountRefresh = request;
  } else {
    inFlightMountRefresh = null;
  }
  return request;
}

// Hook SWR partagé sur /api/settings : une seule clé de cache pour toutes les
// vues (page Images, page Paramètres, bandeau de quota du chat).
export function useSettings(swrConfig?: SWRConfiguration) {
  return useSWR<SettingsPayload>(SETTINGS_SWR_KEY, fetcher, swrConfig);
}

// Variante utilisée par les écrans de consommation (Paramètres > Consommation
// et onglet Création) : contourne au montage et au retour de focus le cache
// serveur et le dedupingInterval SWR afin de refléter l'état exact en base.
export function useFreshSettings(swrConfig?: SWRConfiguration) {
  const swr = useSettings({
    ...swrConfig,
    revalidateOnFocus: false,
  });

  useEffect(() => {
    void refreshSettingsForce({
      coalesce: true,
      windowMs: MOUNT_COALESCE_WINDOW_MS,
    });

    const onFocus = () => {
      void refreshSettingsForce({ coalesce: true });
    };
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  return swr;
}

// Variante pratique dédiée au quota d'images.
export function useImagesUsage() {
  const { data, error, isLoading } = useFreshSettings({
    dedupingInterval: 60_000,
  });
  const usage = resolveImagesUsage(data);
  const refresh = useCallback(
    () => refreshSettingsForce({ coalesce: false }),
    []
  );
  return { error, isLoading, mutate: refresh, usage };
}

// Variante pratique dédiée au quota audio/synthèse vocale.
export function useAudioUsage() {
  const { data, error, isLoading } = useFreshSettings({
    dedupingInterval: 60_000,
  });
  const usage = resolveSpeechUsage(data);
  const refresh = useCallback(
    () => refreshSettingsForce({ coalesce: false }),
    []
  );
  return { error, isLoading, mutate: refresh, usage };
}
