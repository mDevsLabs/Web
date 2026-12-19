"use client";

import { useAuth } from "@/components/auth-provider";

/**
 * État simplifié du tableau de bord compte : les quotas sont centralisés
 * dans l'application mAI (`/settings?tab=usage`).
 */
export function useAccountDashboard() {
  const { user, loading: authLoading, isAuthenticated } = useAuth();

  return {
    user,
    authLoading,
    isAuthenticated,
  };
}
