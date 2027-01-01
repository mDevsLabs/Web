"use client";

import { XIcon } from "@mdevs/icons";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/site/auth-provider";
import { getSafeReturnTo } from "@/lib/auth/return-to";

const DISMISS_KEY = "mai.site.login-invite-dismissed";

/**
 * Ligne fine d'invitation à la connexion intégrée à l'en-tête fixe.
 * Une seule ligne sobre, sans empiéter sur le contenu de la page.
 */
export function LoginInviteBanner() {
  const searchParams = useSearchParams();
  const { isAuthenticated, loading } = useAuth();
  const [visible, setVisible] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    if (loading || isAuthenticated) {
      setVisible(false);
      return;
    }
    try {
      if (sessionStorage.getItem(DISMISS_KEY) === "1") {
        return;
      }
    } catch {
      // Stockage indisponible : on affiche quand même.
    }
    setVisible(true);
  }, [searchParams, loading, isAuthenticated]);

  if (!mounted || !visible || loading || isAuthenticated) {
    return null;
  }

  const dismiss = () => {
    setVisible(false);
    try {
      sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // Fermeture pour cette page uniquement.
    }
  };

  return (
    <div
      aria-live="polite"
      className="flex items-center justify-between gap-3 border-t border-zinc-200 px-1 pt-2 pb-1 text-xs text-zinc-700"
      role="status"
    >
      <p className="min-w-0 truncate">
        Retrouvez vos conversations et vos outils mAI en vous connectant.
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <Link
          className="font-semibold text-zinc-950 underline underline-offset-2 hover:text-zinc-700"
          href={`/login?redirectUrl=${encodeURIComponent(getSafeReturnTo(searchParams.get("redirectUrl")))}`}
        >
          Connexion
        </Link>
        <button
          aria-label="Fermer le message de connexion"
          className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
          onClick={dismiss}
          type="button"
        >
          <XIcon aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
