"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { useSettings } from "@/hooks/use-settings";
import { getTierChatWeeklyLimit } from "@/lib/plans/tier-limits";

export type QuotaToastThreshold = 90 | 100;

const QUOTA_TOAST_STORAGE_PREFIX = "mai.quota-toast";
const memoryShownToasts = new Set<string>();

/** Clé ISO du lundi UTC courant (`YYYY-MM-DD`) en repli si `resetAt` manque. */
export function resolveQuotaWeekKey(
  resetAt?: string | null,
  now: Date = new Date()
): string {
  if (typeof resetAt === "string" && resetAt.trim().length > 0) {
    return resetAt.trim().slice(0, 10);
  }
  const day = now.getUTCDay();
  const diff = now.getUTCDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), diff)
  );
  return monday.toISOString().slice(0, 10);
}

function toastStorageKey(
  weekKey: string,
  threshold: QuotaToastThreshold
): string {
  return `${QUOTA_TOAST_STORAGE_PREFIX}:${weekKey}:${threshold}`;
}

function hasShownThreshold(
  weekKey: string,
  threshold: QuotaToastThreshold
): boolean {
  const key = toastStorageKey(weekKey, threshold);
  if (memoryShownToasts.has(key)) {
    return true;
  }
  try {
    return (
      typeof window !== "undefined" && window.localStorage.getItem(key) === "1"
    );
  } catch {
    return false;
  }
}

function markThresholdShown(
  weekKey: string,
  threshold: QuotaToastThreshold
): void {
  const key = toastStorageKey(weekKey, threshold);
  memoryShownToasts.add(key);
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(key, "1");
    }
  } catch {
    // Repli en mémoire déjà enregistré si localStorage est bloqué.
  }
}

/**
 * Décide quel seuil d'alerte (90 % ou 100 %) doit être notifié cette semaine.
 * Un saut direct à 100 % marque aussi 90 % afin d'éviter un second toast
 * redondant plus tard.
 */
export function consumeQuotaToastThreshold(params: {
  costPercent: number;
  weekKey: string;
}): QuotaToastThreshold | null {
  if (params.costPercent >= 100) {
    if (hasShownThreshold(params.weekKey, 100)) {
      return null;
    }
    markThresholdShown(params.weekKey, 90);
    markThresholdShown(params.weekKey, 100);
    return 100;
  }
  if (params.costPercent >= 90) {
    if (hasShownThreshold(params.weekKey, 90)) {
      return null;
    }
    markThresholdShown(params.weekKey, 90);
    return 90;
  }
  return null;
}

export function resetQuotaToastMemoryForTests(): void {
  memoryShownToasts.clear();
}

// Compteur branché directement sur la source de vérité serveur (`/api/settings`),
// revalidée avec `?force=true` à chaque événement `data-usage` (A4).
export function useQuotaMeter() {
  const { data: costSettings, error: costSettingsError } = useSettings({
    dedupingInterval: 60_000,
    revalidateOnFocus: false,
  });
  const quotaStatus = costSettingsError
    ? "error"
    : costSettings?.aiUsage
      ? "ready"
      : "loading";
  const quotaKnown = quotaStatus === "ready";
  const costAiUsed = quotaKnown ? (costSettings?.aiUsage?.tokensUsed ?? 0) : 0;
  const costAiLimit = quotaKnown
    ? (costSettings?.aiUsage?.limit ??
      getTierChatWeeklyLimit(costSettings?.aiUsage?.tier))
    : 0;
  const isQuotaExhausted =
    quotaKnown && costAiLimit > 0 && costAiUsed >= costAiLimit;
  const costPercent =
    quotaKnown && costAiLimit > 0
      ? Math.min(100, Math.round((costAiUsed / costAiLimit) * 100))
      : 0;
  const weekKey = resolveQuotaWeekKey(costSettings?.aiUsage?.resetAt);

  useEffect(() => {
    if (!quotaKnown || costAiLimit <= 0) {
      return;
    }
    const threshold = consumeQuotaToastThreshold({ costPercent, weekKey });
    if (threshold === 100) {
      toast.error(
        "Tu as atteint 100 % de ton quota hebdomadaire mAI — mise à niveau recommandée."
      );
    } else if (threshold === 90) {
      toast.error(
        "Tu as utilisé 90 % de ton quota hebdomadaire mAI — mise à niveau recommandée."
      );
    }
  }, [costPercent, costAiLimit, quotaKnown, weekKey]);

  return {
    costAiLimit,
    costAiUsed,
    costPercent,
    isQuotaExhausted,
    quotaStatus,
  };
}
