"use client";

import {
  BarChart3Icon,
  BombIcon,
  BrainIcon,
  CalculatorIcon,
  CalendarClockIcon,
  CalendarIcon,
  CloudSunIcon,
  Code2Icon,
  DownloadIcon,
  FileTextIcon,
  FolderArchiveIcon,
  FolderKanbanIcon,
  GhostIcon,
  GlobeIcon,
  HomeIcon,
  ImageIcon,
  LayersIcon,
  LightbulbIcon,
  ListChecksIcon,
  ListIcon,
  NotebookIcon,
  PaletteIcon,
  PenLineIcon,
  PenSquareIcon,
  QrCodeIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
  TrophyIcon,
  Volume2Icon,
  XIcon,
  ZapIcon,
} from "@mdevs/icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { BotGlyph } from "@/components/agents/bot-avatar";
import {
  CommandPopoverShell,
  HighlightMatch,
} from "@/components/chat/command-popover-shell";
import {
  resolveSlashCommandGroup,
  SLASH_GROUP_LABELS,
  SLASH_GROUP_ORDER,
  type SlashGroupId,
} from "@/lib/chat/slash-command-groups";
import { AGENT_EXCLUDED_SLASH_ACTIONS } from "@/lib/chat/slash-command-outcomes";
import type { SlashCommand } from "@/lib/chat/slash-commands-types";
import type { CustomCommand } from "@/lib/db/schema";
import { cn } from "@/lib/utils";

export type { SlashCommandAction } from "@/lib/chat/slash-command-catalog";

export type { SlashCommand };

export const slashCommands: SlashCommand[] = [
  {
    action: "ghost",
    aliases: ["fantome", "incognito", "temporary", "temp"],
    description:
      "Activer / désactiver le Mode fantôme (temporaire, non sauvegardé, sans image)",
    icon: <GhostIcon className="size-3.5" />,
    name: "ghost",
  },
  {
    action: "new",
    description: "Démarrer une nouvelle conversation",
    icon: <PenSquareIcon className="size-3.5" />,
    name: "new",
  },
  {
    action: "clear",
    description: "Effacer la conversation en cours",
    icon: <Trash2Icon className="size-3.5" />,
    name: "clear",
  },
  {
    action: "compact",
    aliases: ["compacter"],
    description:
      "Compacter le contexte de la conversation (conserve vos messages visibles)",
    icon: <LayersIcon className="size-3.5" />,
    name: "compact",
  },
  {
    action: "rename",
    description: "Renommer la conversation en cours",
    icon: <PenLineIcon className="size-3.5" />,
    name: "rename",
  },
  {
    action: "model",
    description: "Ouvre le sélecteur de modèles",
    icon: <ListIcon className="size-3.5" />,
    name: "model",
  },
  {
    action: "bots",
    // `agents`, `agent`, `modeles-agents` et `ia-agents` restent des alias pour
    // conserver les habitudes prises.
    aliases: ["bot", "agents", "agent", "ia-agents", "modeles-agents"],
    description: "Ouvrir le menu de choix des modèles d'agents",
    icon: <BotGlyph className="size-3.5" />,
    name: "bots",
  },
  {
    action: "export",
    aliases: ["exporter", "download", "telecharger"],
    description: "Exporter la conversation en cours (Markdown)",
    icon: <DownloadIcon className="size-3.5" />,
    name: "export",
  },
  {
    action: "usage",
    description: "Paramètres → Consommation (Utilisation de l'IA)",
    icon: <ZapIcon className="size-3.5" />,
    name: "usage",
  },
  {
    action: "library",
    aliases: ["stockage"],
    description: "Ouvrir la Bibliothèque (/library)",
    icon: <FolderArchiveIcon className="size-3.5" />,
    name: "library",
  },
  {
    action: "projects",
    description: "Ouvrir la page Projets",
    icon: <FolderKanbanIcon className="size-3.5" />,
    name: "projects",
  },
  {
    action: "search",
    aliases: ["recherche", "find"],
    description: "Rechercher dans conversations / projets / fichiers",
    icon: <SearchIcon className="size-3.5" />,
    name: "search",
  },
  {
    action: "tasks",
    aliases: ["taches", "plan", "todo"],
    description:
      "Plan de tâches : Agent concevra un plan et une liste de tâches avant d'agir (une seule fois)",
    icon: <ListChecksIcon className="size-3.5" />,
    name: "taches",
  },
  {
    action: "tool-image",
    aliases: ["image", "images", "generate"],
    description:
      "Activer génération d'image (une seule fois, fortement recommandé)",
    icon: <ImageIcon className="size-3.5" />,
    name: "image",
  },
  {
    action: "tool-audio",
    aliases: ["audio", "son", "voice", "speech", "tts", "voix"],
    description:
      "Activer génération audio & voix (une seule fois, fortement recommandé)",
    icon: <Volume2Icon className="size-3.5" />,
    name: "audio",
  },
  {
    action: "tool-web",
    aliases: ["web", "recherche-web", "search-web"],
    description: "Activer recherche Web en temps réel (une seule fois)",
    icon: <GlobeIcon className="size-3.5" />,
    name: "web",
  },
  {
    action: "tool-code",
    aliases: ["code", "execute", "run"],
    description: "Activer exécution de code Pyodide (une seule fois)",
    icon: <Code2Icon className="size-3.5" />,
    name: "code",
  },
  {
    action: "tool-weather",
    aliases: ["weather", "meteo"],
    description: "Activer outil météo (une seule fois)",
    icon: <CloudSunIcon className="size-3.5" />,
    name: "weather",
  },
  {
    action: "tool-doc",
    aliases: ["doc", "document"],
    description: "Activer création/édition de documents (une seule fois)",
    icon: <FileTextIcon className="size-3.5" />,
    name: "doc",
  },
  {
    action: "tool-suggest",
    aliases: ["suggest", "suggestion"],
    description: "Activer suggestions d'amélioration (une seule fois)",
    icon: <LightbulbIcon className="size-3.5" />,
    name: "suggest",
  },
  {
    action: "tool-calc",
    aliases: ["calc", "calcul", "calculatrice", "convert", "conversion"],
    description:
      "Activer calculatrice et conversions d'unités (longueur, masse, température, etc.)",
    icon: <CalculatorIcon className="size-3.5" />,
    name: "calc",
  },
  {
    action: "tool-time",
    aliases: ["time", "date", "heure", "horloge", "fuseau", "timezone"],
    description:
      "Activer date/heure, fuseaux horaires, calculs sur dates (une seule fois)",
    icon: <CalendarIcon className="size-3.5" />,
    name: "time",
  },
  {
    action: "tool-note",
    aliases: ["note", "memo", "mémo"],
    description: "Activer création de note téléchargeable (une seule fois)",
    icon: <NotebookIcon className="size-3.5" />,
    name: "note",
  },
  {
    action: "planning",
    aliases: ["plan", "planification", "schedule"],
    description: "Ouvrir la planification de tâches (/planning)",
    icon: <CalendarClockIcon className="size-3.5" />,
    name: "planning",
  },
  {
    action: "home",
    aliases: ["accueil", "racine"],
    description: "Revenir à l'accueil et démarrer une nouvelle session",
    icon: <HomeIcon className="size-3.5" />,
    name: "home",
  },
  {
    action: "tool-chart",
    aliases: ["chart", "graphique", "diagramme", "plot"],
    description:
      "Activer le générateur de graphiques interactifs (une seule fois)",
    icon: <BarChart3Icon className="size-3.5" />,
    name: "chart",
  },
  {
    action: "tool-memory",
    aliases: ["memory", "memoire", "souvenir"],
    description:
      "Activer l'outil de gestion de la mémoire utilisateur (une seule fois)",
    icon: <BrainIcon className="size-3.5" />,
    name: "memory",
  },
  {
    action: "tool-qr",
    aliases: ["qr", "qrcode"],
    description: "Activer le générateur de QR Code (une seule fois)",
    icon: <QrCodeIcon className="size-3.5" />,
    name: "qr",
  },
  {
    action: "tool-summary",
    aliases: ["summary", "resume", "synthese"],
    description: "Demander une synthèse structurée par sections",
    icon: <FileTextIcon className="size-3.5" />,
    name: "summary",
  },
  {
    action: "quiz",
    aliases: ["quizz", "quizzly", "test"],
    description:
      "Créer un quiz interactif Quizzly (1 à 50 questions avec score)",
    icon: <TrophyIcon className="size-3.5" />,
    name: "quiz",
  },
  {
    action: "tools-clear",
    aliases: ["tools-off", "clear-tools"],
    description: "Désactiver tous les outils",
    icon: <SlidersHorizontalIcon className="size-3.5" />,
    name: "tools-clear",
  },
  {
    action: "theme",
    description: "Basculer entre le thème clair et le thème sombre",
    icon: <PaletteIcon className="size-3.5" />,
    name: "theme",
  },
  {
    action: "delete",
    description: "Supprimer la conversation en cours",
    icon: <XIcon className="size-3.5" />,
    name: "delete",
  },
  {
    action: "purge",
    description: "Supprimer toutes les conversations",
    icon: <BombIcon className="size-3.5" />,
    name: "purge",
  },
];

type SlashCommandMenuProps = {
  id?: string;
  query: string;
  onSelect: (command: SlashCommand) => void;
  onClose: () => void;
  selectedIndex: number;
  supportsTools?: boolean;
  context?: SlashCommandContext;
  customCommands?: SlashCommand[];
};

function SlashCommandMenuItem({
  cmd,
  id,
  index,
  onSelect,
  query,
  selectedIndex,
  supportsTools = true,
}: {
  cmd: SlashCommand;
  id?: string;
  index: number;
  onSelect: (command: SlashCommand) => void;
  query: string;
  selectedIndex: number;
  supportsTools?: boolean;
}) {
  const isTool = cmd.action.startsWith("tool-");
  const isDisabled = isTool && !supportsTools;

  const handleClick = useCallback(() => {
    if (isDisabled) {
      toast.warning(
        "Ce modèle ne prend pas en charge les outils. Cette commande est indisponible pour ce modèle."
      );
      return;
    }
    onSelect(cmd);
  }, [cmd, isDisabled, onSelect]);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
    },
    []
  );

  return (
    <button
      aria-disabled={isDisabled}
      aria-selected={index === selectedIndex && !isDisabled}
      className={cn(
        "flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors",
        isDisabled
          ? "opacity-40 cursor-not-allowed"
          : index === selectedIndex
            ? "bg-muted/70"
            : "hover:bg-muted/40"
      )}
      data-selected={index === selectedIndex && !isDisabled}
      id={id}
      onClick={handleClick}
      onMouseDown={handleMouseDown}
      role="option"
      type="button"
    >
      <div className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/40 bg-background text-muted-foreground">
        {cmd.icon}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-mono text-[13px] font-medium text-foreground">
          /<HighlightMatch query={query} text={cmd.name} />
        </span>
        <span className="truncate text-[11px] text-muted-foreground">
          <HighlightMatch query={query} text={cmd.description} />
        </span>
      </div>
      {isDisabled ? (
        <span className="ml-auto text-[9px] bg-destructive/10 text-destructive font-semibold px-1.5 py-0.2 rounded">
          Sans outils
        </span>
      ) : cmd.action === "custom" ? (
        <span className="ml-auto text-[9px] bg-primary/10 text-primary font-semibold px-1.5 py-0.5 rounded shrink-0">
          Perso
        </span>
      ) : cmd.shortcut ? (
        <span className="ml-auto text-[11px] text-muted-foreground/30">
          {cmd.shortcut}
        </span>
      ) : null}
    </button>
  );
}

export type SlashCommandContext = {
  // Page d'accueil = aucune conversation en cours
  isHome?: boolean;
  // Plans gratuits : /bots et les commandes personnalisées sont masquées — le
  // sélecteur de bots lui-même ne s'affiche pas sur ces comptes.
  isFree?: boolean;
  // Mode d'exécution : « agent » filtre les commandes sans sens dans l'espace
  // Agent (mode fantôme, quiz, outils propres au Chat) et remappe les toggles
  // d'outils vers les options one-shot d'Agent.
  mode?: "agent" | "chat";
};

// Commandes exclues en mode Agent : ce sont celles SANS issue implémentée
// (lib/chat/slash-command-outcomes.ts). La liste est le complément de ce qui
// fonctionne, donc une commande ajoutée sans implémentation disparaît du menu
// Agent au lieu d'y apparaître puis d'échouer sur un toast.

export function customCommandsToSlashCommands(
  commands: CustomCommand[]
): SlashCommand[] {
  return commands
    .filter((c) => c.enabled)
    .map((c) => ({
      action: "custom" as const,
      custom: c,
      description:
        c.description ||
        `Commande personnalisée (${c.actionType})${
          c.usageCount > 0 ? ` — ${c.usageCount} usage(s)` : ""
        }`,
      icon: (
        <span
          className="block size-2.5 rounded-full"
          style={{ backgroundColor: c.color ?? "#6366f1" }}
        />
      ),
      name: c.trigger,
    }));
}

export function getFilteredSlashCommands(
  query: string,
  context?: SlashCommandContext,
  customCommands: SlashCommand[] = []
): SlashCommand[] {
  // Commandes personnalisées en tête de liste
  let list = [...customCommands, ...slashCommands];
  if (context?.mode === "agent") {
    list = list.filter(
      (cmd) =>
        cmd.action === "custom" || !AGENT_EXCLUDED_SLASH_ACTIONS.has(cmd.action)
    );
  }
  if (context?.isHome) {
    // Pas de conversation à exporter sur l'accueil
    list = list.filter((cmd) => cmd.action !== "export");
  }
  if (context?.isFree) {
    // Les commandes personnalisées restent réservées aux forfaits payants : la
    // proposer à un compte Free mènerait à un sélecteur absent. `/bots` n'est
    // plus filtré : les bots sont ouverts à tous et bornés par quota (8 en
    // Free), et le sélecteur est monté pour tous les forfaits. Le filtre est
    // posé ICI, sur le catalogue, plutôt que dans chaque composer — les deux
    // sont alimentés par la même liste.
    list = list.filter((cmd) => cmd.action !== "custom");
  }
  const q = query.toLowerCase().trim();
  if (!q) {
    return list;
  }
  return list.filter((cmd) => {
    const name = cmd.name.toLowerCase();
    if (name.startsWith(q) || name.includes(q)) {
      return true;
    }
    if (
      cmd.aliases?.some(
        (a) => a.toLowerCase().startsWith(q) || a.toLowerCase().includes(q)
      )
    ) {
      return true;
    }
    if (cmd.description.toLowerCase().includes(q)) {
      return true;
    }
    return false;
  });
}

export function SlashCommandMenu({
  id = "composer-slash-listbox",
  query,
  onSelect,
  onClose: _onClose,
  selectedIndex,
  supportsTools = true,
  context,
  customCommands = [],
}: SlashCommandMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [activeGroup, setActiveGroup] = useState<SlashGroupId>("all");
  const allFiltered = useMemo(
    () => getFilteredSlashCommands(query, context, customCommands),
    [query, context, customCommands]
  );

  const tabs = useMemo(() => {
    const counts = new Map<SlashGroupId, number>();
    for (const cmd of allFiltered) {
      const g = resolveSlashCommandGroup(cmd.action);
      counts.set(g, (counts.get(g) ?? 0) + 1);
    }
    return [
      { count: allFiltered.length, id: "all", label: SLASH_GROUP_LABELS.all },
      ...SLASH_GROUP_ORDER.filter((g) => (counts.get(g) ?? 0) > 0).map((g) => ({
        count: counts.get(g) ?? 0,
        id: g,
        label: SLASH_GROUP_LABELS[g],
      })),
    ];
  }, [allFiltered]);

  const filtered = useMemo(
    () =>
      activeGroup === "all"
        ? allFiltered
        : allFiltered.filter(
            (cmd) => resolveSlashCommandGroup(cmd.action) === activeGroup
          ),
    [allFiltered, activeGroup]
  );

  const selectedOptionId = filtered[selectedIndex]
    ? `${id}-option-${selectedIndex}`
    : null;

  useEffect(() => {
    if (!selectedOptionId) {
      return;
    }
    const selected = menuRef.current?.querySelector(`#${selectedOptionId}`);
    if (selected) {
      selected.scrollIntoView({ block: "nearest" });
    }
  }, [selectedOptionId]);

  if (allFiltered.length === 0) {
    return null;
  }

  return (
    <CommandPopoverShell
      activeTab={activeGroup}
      ariaLabel="Commandes slash"
      countLabel={`${filtered.length} commande${filtered.length > 1 ? "s" : ""}`}
      id={id}
      onTabChange={(tabId) => setActiveGroup(tabId as SlashGroupId)}
      shellRef={menuRef}
      tabs={tabs}
      title="Commandes (/)"
    >
      {filtered.map((cmd, index) => (
        <SlashCommandMenuItem
          cmd={cmd}
          id={`${id}-option-${index}`}
          index={index}
          key={`${cmd.action}-${cmd.name}`}
          onSelect={onSelect}
          query={query}
          selectedIndex={selectedIndex}
          supportsTools={supportsTools}
        />
      ))}
    </CommandPopoverShell>
  );
}
