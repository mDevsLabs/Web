"use client";

import { usePathname } from "next/navigation";
import { useAuth } from "@/components/site/auth-provider";
import { getSafeReturnTo } from "@/lib/auth/return-to";

export type NavbarAccount = {
  authHref: string;
  isAuthenticated: boolean;
  logout: () => void;
};

/**
 * Prépare l'action de compte du site : un seul lien vers la connexion de
 * l'hôte, ou une déconnexion. Le site n'a plus d'espace de compte.
 */
export function useNavbarAccount(): NavbarAccount {
  const { isAuthenticated, logout } = useAuth();
  const pathname = usePathname() || "/site";

  return {
    authHref: `/login?redirectUrl=${encodeURIComponent(getSafeReturnTo(pathname))}`,
    isAuthenticated,
    logout,
  };
}
