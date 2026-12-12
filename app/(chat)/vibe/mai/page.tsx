// Fichier généré automatiquement par scripts/build-vibe-routes.mjs — ne pas éditer manuellement.
/**
 * Route /vibe — Studio mAI.
 *
 * Page mince à dessein : la donnée, le thème et la session sont fournis par le
 * layout (app/(chat)/vibe/layout.tsx) et la coquille client (VibeApp). Ce
 * fichier ne fait que nommer la page, ce qui laisse l'App Router précharger la
 * route et gérer l'historique.
 */

import { VibeMaiRoute } from "@/components/vibe/pages/vibe-routes";

export const instant = false;

export default function Page() {
  return <VibeMaiRoute />;
}
