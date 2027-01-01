"use client";

/**
 * Pastille d'état des services, posée sur tout le site vitrine.
 *
 * Elle consultait `https://mai.instatus.com/summary.json` directement depuis le
 * navigateur. Cette origine n'est pas dans `connect-src` (`next.config.ts`) : la
 * requête échouait donc systématiquement, et le `.catch(() => {})` laissait la
 * pastille sur sa valeur d'initialisation `"UP"` — le site affichait
 * « Opérationnel » en permanence, y compris pendant un incident. Un widget de
 * statut qui ne peut pas se taire est pire qu'un widget absent : il détruit la
 * seule information qu'on lui demande de porter.
 *
 * Elle consomme désormais le proxy serveur `/api/site/v1/status`, qui a déjà un
 * délai, un cache de soixante secondes et un repli explicite `UNKNOWN`, et le
 * vocabulaire de `SupportServiceStatus` pour que les deux affichages disent les
 * mêmes mots du même état.
 */

import { useEffect, useState } from "react";
import Link from "@/components/site/router";
import {
  isAbortError,
  isStatusResponse,
  STATUS_PRESENTATION,
} from "@/components/site/support/support-status-presentation";
import type { SupportStatusResponse as SupportStatusPayload } from "@/components/site/support/support-status-types";
import { SITE_API_ROUTES } from "@/lib/site/api-routes";

type Etat = "chargement" | "inconnu" | "prêt";

export function StatusWidget({ inline = false }: { inline?: boolean }) {
  const [status, setStatus] = useState<SupportStatusPayload | null>(null);
  const [etat, setEtat] = useState<Etat>("chargement");
  const [bannerOpen, setBannerOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);

  useEffect(() => {
    if (inline) return;
    const handler = (e: Event) => {
      setBannerOpen((e as CustomEvent<{ open: boolean }>).detail.open);
    };
    const onAssistantToggle = (e: Event) => {
      setAssistantOpen((e as CustomEvent<{ open: boolean }>).detail.open);
    };
    window.addEventListener("mai:cookie-banner", handler);
    window.addEventListener("mai:site-assistant-toggle", onAssistantToggle);
    return () => {
      window.removeEventListener("mai:cookie-banner", handler);
      window.removeEventListener(
        "mai:site-assistant-toggle",
        onAssistantToggle
      );
    };
  }, [inline]);

  useEffect(() => {
    const controller = new AbortController();
    const lire = async () => {
      try {
        const response = await fetch(SITE_API_ROUTES.status, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`Le service de statut a répondu ${response.status}.`);
        }
        const payload: unknown = await response.json();
        if (!isStatusResponse(payload)) {
          throw new Error("Réponse de statut invalide.");
        }
        setStatus(payload);
        setEtat("prêt");
      } catch (reason: unknown) {
        if (isAbortError(reason)) {
          return;
        }
        // Une panne n'est jamais une confirmation : la pastille passe à
        // « État indisponible », elle ne conserve pas ce qu'elle croyait savoir.
        setStatus(null);
        setEtat("inconnu");
      }
    };
    void lire();
    return () => controller.abort();
  }, []);

  // Évite le chevauchement avec le bandeau cookies et mAI Assistant en mode flottant uniquement
  if (!inline && (bannerOpen || assistantOpen)) return null;

  const containerClass = inline
    ? "inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1.5"
    : "fixed left-4 bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] z-30 flex items-center gap-2 max-w-[calc(100vw-6rem)] bg-white border border-zinc-200 shadow-sm rounded-full px-3 py-1.5";

  if (etat === "chargement") {
    return (
      <span className={containerClass} role="status">
        <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-zinc-300" />
        <span className="truncate text-xs font-medium text-zinc-600">
          Vérification de l&apos;état…
        </span>
      </span>
    );
  }

  const presentation =
    etat === "inconnu" || !status
      ? STATUS_PRESENTATION.UNKNOWN
      : STATUS_PRESENTATION[status.page.status];
  const titre = status
    ? status.stale || status.source !== "instatus"
      ? `${presentation.description} Dernière observation connue : ${status.updatedAt}.`
      : presentation.description
    : "Le statut des services n'a pas pu être vérifié.";

  return (
    <Link
      className={`${containerClass} transition-colors hover:border-zinc-400`}
      href="https://mai.instatus.com/"
      rel="noopener noreferrer"
      target="_blank"
      title={titre}
    >
      <span
        aria-hidden="true"
        className={`h-2 w-2 shrink-0 rounded-full ${presentation.dot}`}
      />
      <span className={`truncate text-xs font-medium ${presentation.text}`}>
        {presentation.label}
      </span>
    </Link>
  );
}
