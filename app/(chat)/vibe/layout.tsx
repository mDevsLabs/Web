/**
 * ============================================================================
 * /vibe — LAYOUT DE L'INTÉGRATION
 * ============================================================================
 *
 * Ce layout est le point d'entrée de Vibe dans l'hôte. Il fait trois choses,
 * et chacune est un contrat :
 *
 * 1. IL IMPOSE LA FEUILLE DE STYLE VIBE, ET ELLE SEULE.
 *    `components/vibe/vibe.css` est généré par `scripts/build-vibe-css.mjs` :
 *    tous ses sélecteurs sont ancrés sur `.vibe-root`, l'élément posé par
 *    `<VibeApp>`. Vibe remappe la palette Tailwind (`--color-zinc-*`) ; écrit à
 *    `:root` — comme dans l'app Vite — ce remappage repeindrait le chat, le
 *    sidebar et les réglages de mAI. Le scope n'est pas une précaution
 *    esthétique : c'est ce qui rend l'intégration sans effet de bord.
 *
 * 2. IL LIT LA SESSION DE L'HÔTE, SANS LA REMONTER AU CLIENT.
 *    Le cookie `mai_session_token` est httpOnly : aucun composant client ne peut
 *    le lire — et il ne doit pas le recevoir. Le layout s'en sert uniquement
 *    côté serveur pour dériver `initialSession` ; le navigateur n'obtient aucun
 *    jeton, et les appels Vibe passent par le relais BFF.
 *
 * 3. IL NE DÉCIDE RIEN DE L'AFFICHAGE.
 *    Aucune logique de données : la page vient de l'App Router, la coquille
 *    client (`VibeApp`) gère thème, toasts et temps réel.
 */

import { VibeApp } from "@/components/vibe/vibe-app";
import { getMaiSessionToken } from "@/lib/auth/session";
import { readVibeSession } from "@/lib/vibe/server/hydration";
import "@mdevs/ui/styles.css";
import "@/components/vibe/vibe.css";

// La lecture de `cookies()` (point 2 ci-dessus) rend la route NON INSTANTE, et
// `cacheComponents` l'exige : l'annoncer vaut mieux que de déporter la lecture
// dans un `<Suspense>`.
//
// Le repli d'un `<Suspense>` serait en effet rendu HORS de `.vibe-root` — donc
// avec les jetons de l'hôte, puis remplacé par la coquille de Vibe et son
// propre thème : un clignotement de palette à chaque entrée dans /vibe, pour un
// gain nul. Le layout `(chat)` parent attend de toute façon le même cookie avant
// d'afficher sa barre latérale, et Vibe n'a rien à prérendre sans son jeton.
// Même arbitrage, et mêmes raisons, que `app/(chat)/recherche/page.tsx`.
export const instant = false;

export default async function VibeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const sessionToken = await getMaiSessionToken();
  // Le jeton valide, lu à l'instant, vaut identité : autant en dériver la
  // session (profil, réglages, badges) depuis Postgres, sur le même chemin que
  // celui qu'empruntait le navigateur vers l'API. `readVibeSession` dégrade
  // chaque compartiment à `null` indépendamment — jamais il ne bloque la page.
  const initialSession = sessionToken ? await readVibeSession() : null;
  // Seul un BOOLÉEN traverse la frontière : le client sait qu'une session
  // existe sans jamais recevoir le jeton. Il peut ainsi retenter un `GET /v1/me`
  // si l'hydratation a échoué, au lieu d'afficher son écran de connexion.
  const hasSession = Boolean(sessionToken);

  return (
    <VibeApp hasSession={hasSession} initialSession={initialSession}>
      {children}
    </VibeApp>
  );
}
