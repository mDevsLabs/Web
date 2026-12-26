"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { mutate } from "swr";
import { MODEL_CATALOG_SWR_KEYS } from "@/lib/ai/model-catalog";
import { purgeLegacyAuthStorage } from "@/lib/site/auth-storage";
import {
  downgradeToFree as apiDowngradeToFree,
  logout as apiLogout,
  verifyCode as apiVerifyCode,
  getUsage,
  MaiApiError,
  type MaiUsage,
} from "@/lib/site/mai-api";
import type { BillingProfileInput } from "@/lib/site/pricing-checkout";

// Issue #10 : le jeton de session ne quitte jamais le serveur. Il n'est ni
// dans `localStorage`, ni dans un cookie lisible, ni dans les props ou l'état
// React — les appels passent par le relais BFF, qui lit le cookie httpOnly.

export type AuthUser = {
  id?: string | number;
  email: string;
  username: string;
  phone?: string;
  tier: string;
  avatarUrl?: string;
};

type AuthContextValue = {
  user: AuthUser | null;
  usage: MaiUsage | null;
  loading: boolean;
  isAuthenticated: boolean;
  logout: () => void;
  refreshUsage: () => Promise<MaiUsage | null>;
  switchToFreePlan: () => Promise<string>;
  verifyUpgradeCode: (
    code: string,
    options?: { billing?: BillingProfileInput; paymentMethod?: "code" }
  ) => Promise<string>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  children,
  initialUser = null,
}: {
  children: ReactNode;
  initialUser?: AuthUser | null;
}) {
  const [user, setUser] = useState<AuthUser | null>(initialUser);
  const [usage, setUsage] = useState<MaiUsage | null>(null);
  const [loading, setLoading] = useState(false);
  const [authenticated, setAuthenticated] = useState(Boolean(initialUser));

  const applyUsage = useCallback((data: MaiUsage) => {
    setUsage(data);
    setUser({
      avatarUrl: data.avatarUrl,
      email: data.email,
      phone: data.phone,
      tier: data.tier,
      username: data.username,
    });
    setAuthenticated(true);
  }, []);

  const dropSession = useCallback(() => {
    setAuthenticated(false);
    setUser(null);
    setUsage(null);
  }, []);

  const refreshUsage = useCallback(async (): Promise<MaiUsage | null> => {
    try {
      const data = await getUsage();
      applyUsage(data);
      return data;
    } catch (error) {
      // Une coupure réseau conserve la session ; seul un refus
      // d'authentification la retire (et efface le cookie côté serveur).
      if (error instanceof MaiApiError && [401, 403].includes(error.status)) {
        dropSession();
        void apiLogout().catch(() => undefined);
      }
      return null;
    }
  }, [applyUsage, dropSession]);

  useEffect(() => {
    // À chaque visite : les anciennes clés lisibles (localStorage + cookies)
    // sont effacées (issue #10).
    purgeLegacyAuthStorage();

    let cancelled = false;

    async function hydrate() {
      try {
        let hasSession = Boolean(initialUser);
        if (!hasSession) {
          const meRes = await fetch("/api/site/v1/auth/me", {
            cache: "no-store",
            credentials: "same-origin",
          });
          if (cancelled) return;
          if (!meRes.ok) {
            return;
          }
          const meData = (await meRes.json()) as {
            authenticated?: boolean;
            user?: AuthUser | null;
          };
          if (cancelled) return;
          if (!meData?.authenticated || !meData.user) {
            dropSession();
            return;
          }
          setUser(meData.user);
          setAuthenticated(true);
          hasSession = true;
        }
        if (!hasSession) return;
        const data = await getUsage();
        if (cancelled) return;
        applyUsage(data);
      } catch (error) {
        if (cancelled) return;
        if (error instanceof MaiApiError && [401, 403].includes(error.status)) {
          dropSession();
          void apiLogout().catch(() => undefined);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    hydrate();
    return () => {
      cancelled = true;
    };
  }, [applyUsage, dropSession, initialUser]);

  const logout = useCallback(() => {
    // Le relais efface le cookie httpOnly ; l'état local est purgé quoi qu'il
    // arrive (une panne réseau ne doit pas laisser une session fantôme).
    void apiLogout().catch(() => undefined);
    dropSession();
  }, [dropSession]);

  const syncPlanTransition = useCallback(
    async (nextTier: string) => {
      setUser((prev) => (prev ? { ...prev, tier: nextTier } : prev));
      setUsage((prev) => (prev ? { ...prev, tier: nextTier } : prev));
      await refreshUsage();
      void mutate("/api/settings");
      for (const catalogKey of MODEL_CATALOG_SWR_KEYS) {
        void mutate(catalogKey);
      }
      return nextTier;
    },
    [refreshUsage]
  );

  const verifyUpgradeCode = useCallback(
    async (
      code: string,
      options?: { billing?: BillingProfileInput; paymentMethod?: "code" }
    ) => {
      const res = await apiVerifyCode(code, options);
      if (!res.success) {
        throw new Error(res.error || "Code d'upgrade invalide.");
      }
      return syncPlanTransition(res.tier || "Free");
    },
    [syncPlanTransition]
  );

  const switchToFreePlan = useCallback(async () => {
    const res = await apiDowngradeToFree();
    if (!res.success) {
      throw new Error("Impossible de revenir au forfait Free.");
    }
    return syncPlanTransition(res.tier || "Free");
  }, [syncPlanTransition]);

  const value = useMemo<AuthContextValue>(
    () => ({
      isAuthenticated: authenticated && !!user,
      loading,
      logout,
      refreshUsage,
      switchToFreePlan,
      usage,
      user,
      verifyUpgradeCode,
    }),
    [
      user,
      usage,
      loading,
      authenticated,
      logout,
      refreshUsage,
      switchToFreePlan,
      verifyUpgradeCode,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth doit être utilisé dans un AuthProvider.");
  }
  return ctx;
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}
