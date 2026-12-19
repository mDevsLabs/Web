import { type AgentMode, isAgentMode } from "@/lib/agent/channel";

// Résolution de l'expérience affichée par le shell principal : « chat »,
// « agent », ou « blocked » avec une raison exploitable par l'interface.
//
// Règle centrale : le mode est un CHOIX D'INTERFACE, pas une autorisation.
// Le serveur reste la garde réelle (plan_required sur /api/chat, /api/agent).
// Côté client, on ne verrouille que sur des données CONNUES :
// - `agent.enabled` à false → indisponible pour tout le monde ;
// - forfait gratuit CONNU (tier chargé) → dialogue d'upgrade ;
// - tier EN COURS DE CHARGEMENT ou en échec de récupération → on NE force PAS
//   le retour à Chat : l'utilisateur choisi son mode, la garde serveur
//   arbitre à l'envoi. (Avant ce correctif, un échec de /api/agent/flags
//   mettait `tier = "free"` en cache SWR et réassignait silencieusement les
//   abonnés Plus à l'accueil Chat — bug « impossible de passer en Agent ».)
export type ChatExperience =
  | { status: "chat" }
  | { status: "agent" }
  | { status: "plan" }
  | { status: "may" }
  | { reason: "disabled" | "plan"; status: "blocked" };

export type ChatExperienceInput = {
  agentEnabled: boolean;
  /** Sur mAI Desktop, Agent et Plan locaux sont ouverts dès le forfait Free (Q7).
   *  May ne bénéficie d'AUCUNE exception Desktop Free. */
  isDesktop?: boolean;
  /** Feature flag May pour le compte courant (null = non encore chargé). */
  mayEnabled?: boolean | null;
  mode: string;
  /** tier connu uniquement s'il est chargé ; `null` = chargement / échec. */
  tier: string | null;
};

export function isTierKnownFree(tier: string | null | undefined): boolean {
  if (typeof tier !== "string") {
    return false;
  }
  const normalized = tier.trim().toLowerCase();
  return normalized === "free";
}

export function resolveChatExperience(
  input: ChatExperienceInput
): ChatExperience {
  const {
    agentEnabled,
    isDesktop = false,
    mayEnabled = null,
    mode,
    tier,
  } = input;

  // Mode demandé par l'utilisateur, borné aux valeurs connues. Un stockage
  // corrompu retombe sur « chat » sans jamais lever.
  const requestedMode: AgentMode = isAgentMode(mode) ? mode : "chat";

  if (requestedMode === "chat") {
    return { status: "chat" };
  }

  // Mode May : réservé aux forfaits payants Plus/Pro/Max sur toutes les
  // plateformes (aucune exception Desktop Free) et protégé par feature flag.
  if (requestedMode === "may") {
    if (isTierKnownFree(tier)) {
      return { reason: "plan", status: "blocked" };
    }
    if (mayEnabled === false) {
      return { reason: "disabled", status: "blocked" };
    }
    return { status: "may" };
  }

  if (!agentEnabled) {
    return { reason: "disabled", status: "blocked" };
  }

  // Mode Plan : ouvert dès le forfait Free (Cloud et Desktop Local), strictement
  // en lecture seule côté serveur.
  if (requestedMode === "plan") {
    return { status: "plan" };
  }

  // mode === "agent" : sur Desktop, le runtime local est ouvert dès Free (avec
  // modèles gratuits et quota serveur) ; sur Web Cloud, Agent reste payant.
  if (!isDesktop && isTierKnownFree(tier)) {
    return { reason: "plan", status: "blocked" };
  }
  return { status: "agent" };
}

/** Le sélecteur doit-il afficher le dialogue d'upgrade plutôt qu'un toast ? */
export function blockedExperienceUsesUpgradeDialog(
  experience: ChatExperience
): boolean {
  return experience.status === "blocked" && experience.reason === "plan";
}
