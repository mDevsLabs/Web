"use client";

import { usePathname } from "next/navigation";
import type { AuthUser } from "@/components/site/auth-provider";
import { useAuth } from "@/components/site/auth-provider";
import { getSafeReturnTo } from "@/lib/auth/return-to";
import { CLOUD_STORAGE_LIMITS } from "@/lib/site/mai-api";

export interface NavbarAccount {
  accountHref: string;
  accountInitials: string | null;
  accountLabel: string;
  // Lien vers l'hôte (pas préfixé par /site) pour les visiteurs anonymes.
  authHref: string;
  isAuthenticated: boolean;
  loading: boolean;
  logout: () => void;
  storageLimit: number;
  storagePercent: number;
  storageUsed: number;
  user: AuthUser | null;
}

export function useNavbarAccount(): NavbarAccount {
  const { user, isAuthenticated, loading, logout, cloudStorage } = useAuth();
  const pathname = usePathname() || "/site";
  const storageLimit =
    CLOUD_STORAGE_LIMITS[user?.tier || "Free"] || CLOUD_STORAGE_LIMITS["Free"];
  const storageUsed = cloudStorage?.bytes_used ?? 0;
  const storagePercent =
    cloudStorage?.percent_used ??
    (storageLimit > 0
      ? Math.min(100, Math.round((storageUsed / storageLimit) * 100))
      : 0);

  return {
    accountHref: isAuthenticated ? "/account" : "/account/login",
    authHref: `/login?redirectUrl=${encodeURIComponent(getSafeReturnTo(pathname))}`,
    accountInitials: isAuthenticated
      ? (user?.username || user?.email || "U").slice(0, 2).toUpperCase()
      : null,
    accountLabel: isAuthenticated ? user?.username || "Compte" : "Compte",
    isAuthenticated,
    loading,
    logout,
    storageLimit,
    storagePercent,
    storageUsed,
    user,
  };
}
