/**
 * Route /blackline — le jeu BLACKLINE dans l'hôte mAI.
 *
 * La page est MINCE à dessein : elle lit les réglages du compte et les
 * passe au composant client, qui gère la confirmation d'âge et monte le jeu.
 *
 * AUCUNE LOGIQUE DE JEU ICI : le jeu est un artefact statique, monté par
 * `components/blackline/blackline-host.tsx`. Cette page ne fait que fournir
 * les réglages — la base fait foi, le `localStorage` du jeu reste le repli
 * hors ligne (voir `apps/blackline/src/entry.ts`).
 */

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { BlacklineHost } from "@/components/blackline/blackline-host";
import { requireUser } from "@/lib/auth/require-user";
import { getBlacklineSettings } from "@/lib/blackline/queries";
import { rethrowIfPrerenderError } from "@/lib/next/prerender";
import { lireNomAffiche } from "@/lib/quizzly/display-name";
import { superposerIndicatif } from "@/lib/quizzly/name";

export const metadata: Metadata = {
  description:
    "BLACKWORLD & BLACKLINE — Monde ouvert métropolitain de Blackowl et FPS tactique d'escouade en arènes. Classé PEGI 16.",
  title: "BlackWorld & Blackline | mAI",
};

export default async function BlacklinePage() {
  // Marque la route dynamique avant toute lecture horodatée / session sous
  // `cacheComponents: true` (même contrat que les layouts (chat) et site).
  await connection();
  // L'accès est protégé côté serveur : si le jeton échoue au contrôle complet
  // (signature, révocation, version), on redirige vers la connexion. Les
  // réglages sont lus côté serveur ; un échec DB ponctuel n'empêche pas le jeu
  // de s'ouvrir sur ses réglages locaux.
  const session = await requireUser();
  if (!session) {
    redirect("/site?connexion=1&redirectUrl=%2Fblackline");
  }

  let settings: Record<string, unknown> | null = null;
  let initialProfile: {
    avatarUrl: string | null;
    displayName: string;
    username: string;
  } | null = null;
  try {
    settings = await getBlacklineSettings(session.userId);
    const nom = await lireNomAffiche(session.user);
    initialProfile = {
      avatarUrl: nom.avatarUrl,
      displayName: nom.displayName,
      username: nom.username,
    };
    settings = {
      ...superposerIndicatif(settings, nom.displayName),
      ...(nom.avatarUrl ? { avatarUrl: nom.avatarUrl } : {}),
    };
  } catch (error) {
    rethrowIfPrerenderError(error);
    console.error("GET /blackline : réglages illisibles", error);
  }

  return <BlacklineHost initialProfile={initialProfile} settings={settings} />;
}
