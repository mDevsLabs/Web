"use client";

import {
  BrainIcon,
  CalendarClockIcon,
  CpuIcon,
  FolderArchiveIcon,
  GlobeIcon,
  NotebookIcon,
  SparklesIcon,
  SquareSlashIcon,
} from "@mdevs/icons";
import { useCallback } from "react";
import { toast } from "sonner";
import { AgentIcon } from "@/components/agents/agent-icon";
import { BotGlyph } from "@/components/agents/bot-avatar";
import type { ProjectLite } from "@/hooks/use-projects";
import type { Agent, CustomCommand, McpServer, Skill } from "@/lib/db/schema";
import { IntegrationLogo } from "@/lib/integrations/logo";
import { getIntegrationByPluginId } from "@/lib/integrations/providers";
import { PluginIcon } from "@/lib/plugins/core/icon";
import type { PluginManifest } from "@/lib/plugins/core/types";
import { cn } from "@/lib/utils";
import { ProjectIcon } from "./project-icon";

export type MentionProject = ProjectLite & { description?: string };

export type MentionSelectPayload =
  | { type: "project"; project: MentionProject }
  | { type: "agent"; agent: Agent }
  | { type: "skill"; skill: Skill }
  | { type: "plugin"; plugin: PluginManifest }
  | { type: "mcp"; server: McpServer }
  | { type: "customCommand"; command: CustomCommand }
  | {
      type: "system";
      action: "web" | "library" | "planning" | "notes";
      label: string;
    }
  | { type: "memory" };

export type MentionMenuProps = {
  id?: string;
  query: string;
  // Volontairement `unknown` et non `T[]` : ces listes sortent de caches SWR,
  // dont le contenu n'est garanti par aucun type. Les appelants doivent pouvoir
  // passer un cache pollué sans que le menu casse.
  projects: unknown;
  skills?: unknown;
  plugins?: unknown;
  mcpServers?: unknown;
  agents?: unknown;
  customCommands?: unknown;
  isLoadingProjects?: boolean;
  /** Quota de mémoire atteint pour la portée courante : `add` n'est plus possible. */
  memoryAtLimit?: boolean;
  memoryCount?: number;
  memoryLimit?: number;
  onSelect: (payload: MentionSelectPayload) => void;
  onClose: () => void;
  selectedIndex: number;
  supportsTools?: boolean;
};

// Flat item list for keyboard nav: memory then system then skills then mcp then projects then agents then custom commands
export type FlatMentionItem =
  | { kind: "memory"; id: string; label: string }
  | {
      kind: "system";
      id: string;
      label: string;
      action: "web" | "library" | "planning" | "notes";
      description: string;
    }
  | { kind: "skill"; id: string; label: string; skill: Skill }
  | {
      kind: "plugin";
      id: string;
      label: string;
      plugin: PluginManifest;
    }
  | { kind: "mcp"; id: string; label: string; server: McpServer }
  | { kind: "project"; id: string; label: string; project: MentionProject }
  | { kind: "agent"; id: string; label: string; agent: Agent }
  | {
      kind: "custom-command";
      id: string;
      label: string;
      command: CustomCommand;
    };

// Toutes les listes de ce menu sont lues dans des caches SWR. Une réponse
// d'erreur (`{ code, message, status }`) ou un `null` empoisonnent le cache, et
// le `= []` par défaut de SWR ne couvre que `undefined` : le premier `.map`
// faisait alors tomber le composer entier, pas seulement le menu. On normalise
// une fois pour toutes, ici, plutôt que de faire confiance à chaque appelant —
// un menu de mention inerte coûte infiniment moins cher qu'un écran d'erreur.
export function toList<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function buildFlatList(
  query: string,
  projects: unknown,
  skills: unknown,
  mcpServers: unknown,
  agents: unknown,
  customCommands: unknown,
  plugins: unknown
): FlatMentionItem[] {
  const q = query.toLowerCase().trim();
  const projectList = toList<MentionProject>(projects);
  const skillList = toList<Skill>(skills);
  const mcpList = toList<McpServer>(mcpServers);
  const agentList = toList<Agent>(agents);
  const customCommandList = toList<CustomCommand>(customCommands);
  const pluginList = toList<PluginManifest>(plugins);

  const memoryItems: FlatMentionItem[] =
    !q || "memory".includes(q) || "mémoire".includes(q) || "memoire".includes(q)
      ? [{ id: "memory", kind: "memory" as const, label: "Memory" }]
      : [];

  const systemCandidates: Array<{
    action: "web" | "library" | "planning" | "notes";
    description: string;
    id: string;
    label: string;
  }> = [
    {
      action: "web",
      description: "Recherche Web en temps réel",
      id: "sys-web",
      label: "Web",
    },
    {
      action: "library",
      description: "Bibliothèque, fichiers et documents",
      id: "sys-library",
      label: "Bibliothèque",
    },
    {
      action: "planning",
      description: "Tâches planifiées et automatisées",
      id: "sys-planning",
      label: "Planning",
    },
  ];

  const systemItems: FlatMentionItem[] = systemCandidates
    .filter(
      (s) =>
        !q ||
        s.label.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.action.includes(q)
    )
    .map((s) => ({
      action: s.action,
      description: s.description,
      id: s.id,
      kind: "system" as const,
      label: s.label,
    }));

  const filteredSkills = q
    ? skillList.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          (s.description ?? "").toLowerCase().includes(q) ||
          (Array.isArray(s.tags) &&
            s.tags.some((t) => t.toLowerCase().includes(q)))
      )
    : skillList;

  const filteredPlugins = q
    ? pluginList.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.tags.some((t) => t.toLowerCase().includes(q)) ||
          p.tools.some(
            (tool) =>
              tool.label.toLowerCase().includes(q) ||
              tool.description.toLowerCase().includes(q)
          )
      )
    : pluginList;

  const filteredMcp = mcpList.filter(
    (m) =>
      m.isEnabled &&
      (!q ||
        m.name.toLowerCase().includes(q) ||
        (m.description ?? "").toLowerCase().includes(q))
  );

  const filteredProjects = q
    ? projectList.filter(
        (p) =>
          p.name.toLowerCase().includes(q) || p.name.toLowerCase().startsWith(q)
      )
    : projectList;

  const filteredAgents = q
    ? agentList.filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          (a.description ?? "").toLowerCase().includes(q) ||
          (a.instructions ?? "").toLowerCase().includes(q)
      )
    : agentList;

  const skillItems: FlatMentionItem[] = filteredSkills.map((s) => ({
    id: s.id,
    kind: "skill" as const,
    label: s.name,
    skill: s,
  }));

  const pluginItems: FlatMentionItem[] = filteredPlugins.map((p) => ({
    id: p.id,
    kind: "plugin" as const,
    label: p.name,
    plugin: p,
  }));

  const mcpItems: FlatMentionItem[] = filteredMcp.map((m) => ({
    id: m.id,
    kind: "mcp" as const,
    label: m.name,
    server: m,
  }));

  const projectItems: FlatMentionItem[] = filteredProjects.map((p) => ({
    id: p.id,
    kind: "project" as const,
    label: p.name,
    project: p,
  }));

  const agentItems: FlatMentionItem[] = filteredAgents.map((a) => ({
    agent: a,
    id: a.id,
    kind: "agent" as const,
    label: a.name,
  }));

  const filteredCustom = customCommandList.filter(
    (c) =>
      c.enabled &&
      (!q ||
        c.trigger.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        (c.description ?? "").toLowerCase().includes(q))
  );

  const customItems: FlatMentionItem[] = filteredCustom.map((c) => ({
    command: c,
    id: c.id,
    kind: "custom-command" as const,
    label: c.trigger,
  }));

  return [
    ...memoryItems,
    ...systemItems,
    ...skillItems,
    ...pluginItems,
    ...mcpItems,
    ...projectItems,
    ...agentItems,
    ...customItems,
  ];
}

export function getFilteredMentionItems(
  query: string,
  projects: unknown,
  skills?: unknown,
  mcpServers?: unknown,
  agents?: unknown,
  customCommands?: unknown,
  plugins?: unknown
): FlatMentionItem[] {
  return buildFlatList(
    query,
    projects,
    skills,
    mcpServers,
    agents,
    customCommands,
    plugins
  );
}

export function MentionItem({
  id,
  item,
  isSelected,
  memoryAtLimit,
  memoryCount,
  memoryLimit,
  onSelect,
  supportsTools = true,
}: {
  id?: string;
  item: FlatMentionItem;
  isSelected: boolean;
  memoryAtLimit?: boolean;
  memoryCount?: number;
  memoryLimit?: number;
  onSelect: (payload: MentionSelectPayload) => void;
  supportsTools?: boolean;
}) {
  const isToolFeature =
    item.kind === "skill" || item.kind === "mcp" || item.kind === "plugin";
  const isMemoryBlocked =
    item.kind === "memory" &&
    Boolean(memoryAtLimit) &&
    typeof memoryLimit === "number" &&
    memoryLimit > 0;
  const isDisabled = (isToolFeature && !supportsTools) || isMemoryBlocked;

  const handleClick = useCallback(() => {
    if (isMemoryBlocked) {
      toast.warning(
        `Limite de mémoires atteinte (${memoryCount ?? memoryLimit ?? 0}/${memoryLimit}) — libérez de l'espace dans l'onglet Mémoire des paramètres.`
      );
      return;
    }
    if (isDisabled) {
      toast.warning(
        "Ce modèle ne prend pas en charge les outils (tools). Les compétences et serveurs MCP sont désactivés."
      );
      return;
    }
    if (item.kind === "skill") {
      onSelect({ skill: item.skill, type: "skill" });
    } else if (item.kind === "plugin") {
      onSelect({ plugin: item.plugin, type: "plugin" });
    } else if (item.kind === "mcp") {
      onSelect({ server: item.server, type: "mcp" });
    } else if (item.kind === "project") {
      onSelect({ project: item.project, type: "project" });
    } else if (item.kind === "system") {
      onSelect({ action: item.action, label: item.label, type: "system" });
    } else if (item.kind === "memory") {
      onSelect({ type: "memory" });
    } else if (item.kind === "custom-command") {
      onSelect({ command: item.command, type: "customCommand" });
    } else {
      onSelect({ agent: item.agent, type: "agent" });
    }
  }, [isDisabled, isMemoryBlocked, item, memoryCount, memoryLimit, onSelect]);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
  }, []);

  if (item.kind === "system") {
    const iconMap = {
      library: <FolderArchiveIcon className="size-3.5" />,
      notes: <NotebookIcon className="size-3.5" />,
      planning: <CalendarClockIcon className="size-3.5" />,
      web: <GlobeIcon className="size-3.5" />,
    };

    return (
      <button
        aria-selected={isSelected && !isDisabled}
        className={cn(
          "flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors cursor-pointer",
          isSelected ? "bg-muted/70" : "hover:bg-muted/40"
        )}
        data-selected={isSelected}
        id={id}
        onClick={handleClick}
        onMouseDown={handleMouseDown}
        role="option"
        type="button"
      >
        <div className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          {iconMap[item.action]}
        </div>
        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[13px] font-medium text-foreground truncate">
              @{item.label}
            </span>
            <span className="text-[10px] bg-primary/10 text-primary font-semibold px-1.5 py-0.2 rounded">
              Contenu
            </span>
          </div>
          <span className="text-[11px] text-muted-foreground/70 truncate">
            {item.description}
          </span>
        </div>
      </button>
    );
  }

  if (item.kind === "memory") {
    return (
      <button
        aria-selected={isSelected && !isDisabled}
        className={cn(
          "flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors",
          isDisabled
            ? "opacity-40 cursor-not-allowed"
            : isSelected
              ? "bg-muted/70"
              : "hover:bg-muted/40"
        )}
        data-selected={isSelected && !isDisabled}
        id={id}
        onClick={handleClick}
        onMouseDown={handleMouseDown}
        role="option"
        type="button"
      >
        <div className="flex size-6 shrink-0 items-center justify-center rounded-md bg-info/10 text-info">
          <BrainIcon className="size-3.5" />
        </div>
        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[13px] font-medium text-foreground truncate">
              @{item.label}
            </span>
            <span className="rounded bg-info/10 px-1.5 py-0.2 text-[10px] font-semibold text-info">
              Mémoire
            </span>
            {isMemoryBlocked &&
              typeof memoryLimit === "number" &&
              memoryLimit > 0 && (
                <span className="text-[9px] bg-destructive/10 text-destructive font-semibold px-1.5 py-0.2 rounded">
                  Limite atteinte ({memoryCount ?? 0}/{memoryLimit})
                </span>
              )}
          </div>
          <span className="text-[11px] text-muted-foreground/70 truncate">
            {isMemoryBlocked
              ? "Libérez de l'espace dans l'onglet Mémoire des paramètres"
              : "L'IA pourra retenir, retrouver ou oublier des informations"}
          </span>
        </div>
      </button>
    );
  }

  if (item.kind === "skill") {
    return (
      <button
        aria-selected={isSelected && !isDisabled}
        className={cn(
          "flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors",
          isDisabled
            ? "opacity-40 cursor-not-allowed"
            : isSelected
              ? "bg-muted/70"
              : "hover:bg-muted/40"
        )}
        data-selected={isSelected && !isDisabled}
        id={id}
        onClick={handleClick}
        onMouseDown={handleMouseDown}
        role="option"
        type="button"
      >
        <div
          className="flex size-6 shrink-0 items-center justify-center rounded-md text-white text-xs font-bold"
          style={{ backgroundColor: item.skill.color || "#6366f1" }}
        >
          <SparklesIcon className="size-3.5" />
        </div>
        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[13px] font-medium text-foreground truncate">
              @{item.label}
            </span>
            <span className="text-[10px] bg-primary/10 text-primary font-semibold px-1.5 py-0.2 rounded">
              Skill
            </span>
            {isDisabled && (
              <span className="text-[9px] bg-destructive/10 text-destructive font-semibold px-1.5 py-0.2 rounded">
                Non pris en charge
              </span>
            )}
          </div>
          {item.skill.description && (
            <span className="text-[11px] text-muted-foreground/70 truncate">
              {item.skill.description}
            </span>
          )}
        </div>
      </button>
    );
  }

  if (item.kind === "plugin") {
    return (
      <button
        aria-selected={isSelected && !isDisabled}
        className={cn(
          "flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors",
          isDisabled
            ? "opacity-40 cursor-not-allowed"
            : isSelected
              ? "bg-muted/70"
              : "hover:bg-muted/40"
        )}
        data-selected={isSelected && !isDisabled}
        id={id}
        onClick={handleClick}
        onMouseDown={handleMouseDown}
        role="option"
        type="button"
      >
        <div className="flex size-6 shrink-0 items-center justify-center rounded-md border border-border/40 bg-background">
          {(() => {
            const desc = getIntegrationByPluginId(item.plugin.id);
            return desc ? (
              <IntegrationLogo className="size-3.5" descriptor={desc} />
            ) : (
              <PluginIcon className="size-3.5" icon={item.plugin.icon} />
            );
          })()}
        </div>
        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[13px] font-medium text-foreground truncate">
              @{item.label}
            </span>
            <span className="rounded bg-success/10 px-1.5 py-0.2 text-[10px] font-semibold text-success">
              Plugin
            </span>
            {isDisabled && (
              <span className="text-[9px] bg-destructive/10 text-destructive font-semibold px-1.5 py-0.2 rounded">
                Non pris en charge
              </span>
            )}
          </div>
          <span className="text-[11px] text-muted-foreground/70 truncate">
            {item.plugin.tools.map((tool) => tool.label).join(" · ")}
          </span>
        </div>
      </button>
    );
  }

  if (item.kind === "mcp") {
    return (
      <button
        aria-selected={isSelected && !isDisabled}
        className={cn(
          "flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors",
          isDisabled
            ? "opacity-40 cursor-not-allowed"
            : isSelected
              ? "bg-muted/70"
              : "hover:bg-muted/40"
        )}
        data-selected={isSelected && !isDisabled}
        id={id}
        onClick={handleClick}
        onMouseDown={handleMouseDown}
        role="option"
        type="button"
      >
        <div className="flex size-6 shrink-0 items-center justify-center rounded-md bg-info/10 text-info">
          <CpuIcon className="size-3.5" />
        </div>
        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[13px] font-medium text-foreground truncate">
              @{item.label}
            </span>
            <span className="rounded bg-info/10 px-1.5 py-0.2 text-[10px] font-semibold uppercase text-info">
              {item.server.transport}
            </span>
            {isDisabled && (
              <span className="text-[9px] bg-destructive/10 text-destructive font-semibold px-1.5 py-0.2 rounded">
                Non pris en charge
              </span>
            )}
          </div>
          {item.server.description && (
            <span className="text-[11px] text-muted-foreground/70 truncate">
              {item.server.description}
            </span>
          )}
        </div>
      </button>
    );
  }

  if (item.kind === "project") {
    return (
      <button
        aria-selected={isSelected && !isDisabled}
        className={cn(
          "flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors",
          isSelected ? "bg-muted/70" : "hover:bg-muted/40"
        )}
        data-selected={isSelected}
        id={id}
        onClick={handleClick}
        onMouseDown={handleMouseDown}
        role="option"
        type="button"
      >
        <div
          className="flex size-6 shrink-0 items-center justify-center rounded-md"
          style={{
            background: `${item.project.color}18`,
            color: item.project.color,
          }}
        >
          <ProjectIcon
            className="size-3.5"
            name={item.project.icon}
            style={{ color: item.project.color }}
          />
        </div>
        <span className="text-[13px] font-medium text-foreground truncate">
          @{item.label}
        </span>
        <span className="text-[11px] text-muted-foreground/60 truncate ml-1">
          Projet — {item.project.chatCount ?? 0} discussions
        </span>
      </button>
    );
  }

  if (item.kind === "custom-command") {
    return (
      <button
        aria-selected={isSelected && !isDisabled}
        className={cn(
          "flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors",
          isSelected ? "bg-muted/70" : "hover:bg-muted/40"
        )}
        data-selected={isSelected}
        id={id}
        onClick={handleClick}
        onMouseDown={handleMouseDown}
        role="option"
        type="button"
      >
        <div
          className="flex size-6 shrink-0 items-center justify-center rounded-md text-white"
          style={{ backgroundColor: item.command.color || "#6366f1" }}
        >
          <AgentIcon icon={item.command.icon} size={14} variant="plain" />
        </div>
        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[13px] font-medium text-foreground truncate">
              @{item.label}
            </span>
            <span className="text-[10px] bg-primary/10 text-primary font-semibold px-1.5 py-0.2 rounded flex items-center gap-1">
              <SquareSlashIcon className="size-3" /> Commande
            </span>
          </div>
          {item.command.description && (
            <span className="text-[11px] text-muted-foreground/70 truncate">
              {item.command.description}
            </span>
          )}
        </div>
      </button>
    );
  }

  // Agent
  return (
    <button
      aria-selected={isSelected && !isDisabled}
      className={cn(
        "flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors",
        isSelected ? "bg-muted/70" : "hover:bg-muted/40"
      )}
      data-selected={isSelected}
      id={id}
      onClick={handleClick}
      onMouseDown={handleMouseDown}
      role="option"
      type="button"
    >
      <div
        className="flex size-6 shrink-0 items-center justify-center rounded-md text-white text-xs"
        style={{ backgroundColor: (item as any).agent.color || "#6366f1" }}
      >
        <AgentIcon icon={(item as any).agent.icon} size={14} variant="plain" />
      </div>
      <div className="flex flex-col min-w-0">
        <span className="text-[13px] font-medium text-foreground truncate flex items-center gap-1.5">
          @{item.label}
          <span className="text-[10px] bg-muted px-1.5 py-0.2 rounded font-semibold flex items-center gap-1">
            <BotGlyph className="size-3" /> Modèle d&apos;agent
          </span>
        </span>
        {(item as any).agent.description && (
          <span className="text-[11px] text-muted-foreground/70 truncate">
            {(item as any).agent.description}
          </span>
        )}
      </div>
    </button>
  );
}
