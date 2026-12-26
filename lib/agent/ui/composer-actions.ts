import {
  BrainIcon,
  FolderIcon,
  GlobeIcon,
  ImageIcon,
  LibraryIcon,
  MicIcon,
  PaperclipIcon,
  SearchIcon,
  WrenchIcon,
} from "@mdevs/icons";
import type { AgentFlagKey } from "@/lib/agent/flags";
import type { ModelCapabilities } from "@/lib/ai/registry/capabilities";

// Registre des actions du menu « + » partagé par Agent, Plan et Chat. Ajouter
// une capacité ne demande aucune modification du composer : on déclare une
// entrée ici, puis on gère son état dans le composer hôte. Les entrées
// indisponibles sont automatiquement grisées avec leur explication.
//
// Les entrées « one-shot » (image, audio, web, mémoire) activent une option
// pour le PROCHAIN envoi uniquement. Elles ne portent pas de panneau : leur état
// est rendu par des chips sous la barre.

export type AgentComposerActionId =
  | "audio"
  | "deep-research"
  | "files"
  | "image"
  | "library"
  | "memory"
  | "project"
  | "tools"
  | "web";

export type AgentComposerMode = "agent" | "chat" | "plan";

export type AgentComposerAvailability = {
  capabilities?: Pick<ModelCapabilities, "file" | "image" | "tools" | "vision">;
  flags: Partial<Record<AgentFlagKey, boolean>>;
  isGhostMode?: boolean;
  memoryAtLimit?: boolean;
  mode?: AgentComposerMode;
};

export type AgentComposerAction = {
  description: string;
  icon: React.ComponentType<any>;
  id: AgentComposerActionId;
  label: string;
  requiresFlag?: AgentFlagKey;
  unavailableReason?: (
    availability: AgentComposerAvailability
  ) => string | null;
};

function modelLacksFiles(
  availability: AgentComposerAvailability
): string | null {
  const capabilities = availability.capabilities;
  if (!capabilities) {
    return null;
  }
  if (capabilities.file || capabilities.image || capabilities.vision) {
    return null;
  }
  return "Ce modèle ne prend pas en charge ce type de fichier.";
}

function modelLacksTools(
  availability: AgentComposerAvailability
): string | null {
  if (availability.capabilities && !availability.capabilities.tools) {
    return "Ce modèle ne prend pas en charge les outils.";
  }
  return null;
}

export const AGENT_COMPOSER_ACTIONS: AgentComposerAction[] = [
  {
    description: "Ajouter des fichiers depuis la bibliothèque ou l'appareil.",
    icon: PaperclipIcon,
    id: "files",
    label: "Fichiers",
    requiresFlag: "agent.files",
    unavailableReason: modelLacksFiles,
  },
  {
    description:
      "Choisir des fichiers déjà enregistrés dans votre bibliothèque.",
    icon: LibraryIcon,
    id: "library",
    label: "Bibliothèque",
    requiresFlag: "agent.files",
    unavailableReason: modelLacksFiles,
  },
  {
    description:
      "Activer la génération d'image pour la prochaine tâche (one-shot).",
    icon: ImageIcon,
    id: "image",
    label: "Créer une image",
    unavailableReason: (availability) => {
      if (availability.mode === "plan") {
        return "Indisponible en mode Plan (lecture seule).";
      }
      if (availability.isGhostMode) {
        return "Indisponible en Mode fantôme.";
      }
      return availability.mode === "chat"
        ? modelLacksTools(availability)
        : null;
    },
  },
  {
    description:
      "Activer la synthèse vocale pour la prochaine tâche (one-shot).",
    icon: MicIcon,
    id: "audio",
    label: "Créer un audio",
    unavailableReason: (availability) => {
      if (availability.mode === "plan") {
        return "Indisponible en mode Plan (lecture seule).";
      }
      if (availability.isGhostMode) {
        return "Indisponible en Mode fantôme.";
      }
      return availability.mode === "chat"
        ? modelLacksTools(availability)
        : null;
    },
  },
  {
    description:
      "Lancer une recherche multi-sources en arrière-plan (rapport sourcé, export PDF/Markdown).",
    icon: SearchIcon,
    id: "deep-research",
    label: "Recherche approfondie",
  },
  {
    description: "Activer la recherche Web pour la prochaine tâche (one-shot).",
    icon: GlobeIcon,
    id: "web",
    label: "Recherche Web",
    unavailableReason: (availability) =>
      availability.mode === "chat" ? modelLacksTools(availability) : null,
  },
  {
    description:
      "Activer la gestion de la mémoire pour la prochaine tâche (one-shot).",
    icon: BrainIcon,
    id: "memory",
    label: "Mémoire",
    unavailableReason: (availability) => {
      if (availability.mode === "plan") {
        return "Indisponible en mode Plan (lecture seule).";
      }
      if (availability.mode === "chat") {
        const noTools = modelLacksTools(availability);
        if (noTools) {
          return noTools;
        }
        if (availability.memoryAtLimit) {
          return "Limite de mémoires atteinte.";
        }
      }
      return null;
    },
  },
  {
    description: "Relier la tâche à un projet et à ses ressources.",
    icon: FolderIcon,
    id: "project",
    label: "Projet",
    requiresFlag: "agent.projects",
  },
  {
    description: "Choisir les outils autorisés pour cet échange.",
    icon: WrenchIcon,
    id: "tools",
    label: "Outils",
    unavailableReason: (availability) =>
      availability.mode === "chat" ? modelLacksTools(availability) : null,
  },
];

export function getAgentComposerAction(
  id: AgentComposerActionId
): AgentComposerAction {
  const found = AGENT_COMPOSER_ACTIONS.find((action) => action.id === id);
  if (!found) {
    throw new Error(`Action de composer inconnue : ${id}`);
  }
  return found;
}

export function resolveComposerActionAvailability(
  action: AgentComposerAction,
  availability: AgentComposerAvailability
): { available: boolean; reason?: string } {
  if (
    availability.mode !== "chat" &&
    action.requiresFlag &&
    !availability.flags[action.requiresFlag]
  ) {
    return { available: false, reason: "Fonctionnalité désactivée." };
  }
  const reason = action.unavailableReason?.(availability);
  if (reason) {
    return { available: false, reason };
  }
  return { available: true };
}
