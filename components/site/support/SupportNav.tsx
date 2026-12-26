"use client";

import {
  BarChart3Icon as BarChart3,
  LifeBuoyIcon as LifeBuoy,
  MessageSquareIcon as MessageSquare,
} from "@mdevs/icons";
import { useAuth } from "@/components/site/auth-provider";
import Link from "@/components/site/router";

/**
 * Navigation secondaire de l'Assistance.
 * Les entrées nécessitant un compte (« Mes tickets », « Statistiques »)
 * sont étiquetées « Compte requis » pour les visiteurs anonymes.
 */
export function SupportNav() {
  const { isAuthenticated } = useAuth();

  return (
    <nav
      aria-label="Navigation assistance"
      className="flex flex-wrap gap-2 text-xs font-semibold"
    >
      <Link
        className="flex min-h-[40px] items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-zinc-800 transition-colors hover:border-zinc-400 hover:bg-zinc-50"
        href="/support"
      >
        <LifeBuoy aria-hidden="true" className="h-4 w-4 text-zinc-900" />
        Vue d&apos;ensemble
      </Link>
      {isAuthenticated ? (
        <>
          <Link
            className="flex min-h-[40px] items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-zinc-800 transition-colors hover:border-zinc-400 hover:bg-zinc-50"
            href="/support/tickets"
          >
            <MessageSquare
              aria-hidden="true"
              className="h-4 w-4 text-zinc-900"
            />
            Mes tickets et historique
          </Link>
          <Link
            className="flex min-h-[40px] items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-zinc-800 transition-colors hover:border-zinc-400 hover:bg-zinc-50"
            href="/support/stats"
          >
            <BarChart3 aria-hidden="true" className="h-4 w-4 text-zinc-900" />
            Statistiques
          </Link>
        </>
      ) : (
        <>
          <Link
            className="flex min-h-[40px] items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-2 text-zinc-700 transition-colors hover:border-zinc-400"
            href="/support/tickets"
          >
            <MessageSquare
              aria-hidden="true"
              className="h-4 w-4 text-zinc-600"
            />
            <span>Mes tickets</span>
            <span className="rounded-full border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-600">
              Compte requis
            </span>
          </Link>
          <Link
            className="flex min-h-[40px] items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-2 text-zinc-700 transition-colors hover:border-zinc-400"
            href="/support/stats"
          >
            <BarChart3 aria-hidden="true" className="h-4 w-4 text-zinc-600" />
            <span>Statistiques</span>
            <span className="rounded-full border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-600">
              Compte requis
            </span>
          </Link>
        </>
      )}
    </nav>
  );
}
