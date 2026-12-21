"use client";

import { BrainIcon, GlobeIcon, PlusIcon, SquareSlashIcon } from "@mdevs/icons";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { BotGlyph } from "@/components/agents/bot-avatar";
import { CommandPopoverShell } from "@/components/chat/command-popover-shell";
import type { Agent, CustomCommand, McpServer, Skill } from "@/lib/db/schema";
import type { PluginManifest } from "@/lib/plugins/core/types";
import { cn } from "@/lib/utils";
import {
  buildFlatList,
  type FlatMentionItem,
  getFilteredMentionItems,
  MentionItem,
  type MentionMenuProps,
  type MentionProject,
  type MentionSelectPayload,
  toList,
} from "./mention-menu-items";

export type { FlatMentionItem, MentionSelectPayload };
export { getFilteredMentionItems };

export function MentionMenu({
  id = "composer-mention-listbox",
  query,
  projects: rawProjects,
  skills: rawSkills,
  plugins: rawPlugins,
  mcpServers: rawMcpServers,
  agents: rawAgents,
  customCommands: rawCustomCommands,
  isLoadingProjects,
  memoryAtLimit,
  memoryCount,
  memoryLimit,
  onSelect,
  onClose: _onClose,
  selectedIndex,
  supportsTools = true,
}: MentionMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [activeTab, setActiveTab] = useState<string>("all");

  // Normalisation immédiate : sans elle `projects.length` levait sur un cache
  // non tableau, et le composer entier tombait avec.
  const projects = toList<MentionProject>(rawProjects);
  const skills = toList<Skill>(rawSkills);
  const plugins = toList<PluginManifest>(rawPlugins);
  const mcpServers = toList<McpServer>(rawMcpServers);
  const agents = toList<Agent>(rawAgents);
  const customCommands = toList<CustomCommand>(rawCustomCommands);

  const flat = useMemo(
    () =>
      buildFlatList(
        query,
        projects,
        skills,
        mcpServers,
        agents,
        customCommands,
        plugins
      ),
    [query, projects, skills, mcpServers, agents, customCommands, plugins]
  );

  const memoryItems = flat.filter((i) => i.kind === "memory");
  const systemItems = flat.filter((i) => i.kind === "system");
  const skillItems = flat.filter((i) => i.kind === "skill");
  const pluginItems = flat.filter((i) => i.kind === "plugin");
  const mcpItems = flat.filter((i) => i.kind === "mcp");
  const projectItems = flat.filter((i) => i.kind === "project");
  const agentItems = flat.filter((i) => i.kind === "agent");
  const customCommandItems = flat.filter((i) => i.kind === "custom-command");

  const tabs = useMemo(
    () =>
      [
        { count: flat.length, id: "all", label: "Tout" },
        {
          count: memoryItems.length + systemItems.length,
          id: "refs",
          label: "Références",
        },
        { count: pluginItems.length, id: "plugin", label: "Plugins" },
        { count: skillItems.length, id: "skill", label: "Skills" },
        { count: mcpItems.length, id: "mcp", label: "MCP" },
        { count: projectItems.length, id: "project", label: "Projets" },
        { count: agentItems.length, id: "agent", label: "Agents" },
        {
          count: customCommandItems.length,
          id: "custom",
          label: "Commandes",
        },
      ].filter((t) => t.id === "all" || t.count > 0),
    [
      flat.length,
      memoryItems.length,
      systemItems.length,
      pluginItems.length,
      skillItems.length,
      mcpItems.length,
      projectItems.length,
      agentItems.length,
      customCommandItems.length,
    ]
  );

  const showSection = (tabId: string) =>
    activeTab === "all" || activeTab === tabId;

  const selectedOptionId = flat[selectedIndex]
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

  const showNoProject = !isLoadingProjects && projects.length === 0;

  if (flat.length === 0 && !showNoProject) {
    return null;
  }

  return (
    <CommandPopoverShell
      activeTab={activeTab}
      ariaLabel="Mentions"
      countLabel={`${flat.length} résultat${flat.length > 1 ? "s" : ""}`}
      id={id}
      onTabChange={setActiveTab}
      shellRef={menuRef}
      tabs={tabs}
      title="Mentions (@)"
    >
      <div>
        {/* Section Mémoire (@Memory) */}
        {showSection("refs") && memoryItems.length > 0 && (
          <>
            <div className="px-4 py-2 bg-muted/40 border-b border-border/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <BrainIcon className="size-3.5" /> Mémoire
              </span>
            </div>
            {memoryItems.map((item) => {
              const flatIndex = flat.indexOf(item);
              return (
                <MentionItem
                  id={`${id}-option-${flatIndex}`}
                  isSelected={flatIndex === selectedIndex}
                  item={item}
                  key={`mem-${item.id}`}
                  memoryAtLimit={memoryAtLimit}
                  memoryCount={memoryCount}
                  memoryLimit={memoryLimit}
                  onSelect={onSelect}
                />
              );
            })}
          </>
        )}

        {/* Section système (Web, Library, Planning, Notes) */}
        {showSection("refs") && systemItems.length > 0 && (
          <>
            <div className="px-4 py-2 bg-muted/40 border-b border-border/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <GlobeIcon className="size-3.5" /> Références
            </div>
            {systemItems.map((item) => {
              const flatIndex = flat.indexOf(item);
              return (
                <MentionItem
                  id={`${id}-option-${flatIndex}`}
                  isSelected={flatIndex === selectedIndex}
                  item={item}
                  key={`system-${item.id}`}
                  onSelect={onSelect}
                />
              );
            })}
          </>
        )}

        {/* Section Skills */}
        {showSection("skill") && skillItems.length > 0 && (
          <>
            <div className="px-4 py-2 bg-muted/40 border-b border-border/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
              <span>Compétences / Skills</span>
              <span
                className={cn(
                  "text-[10px] normal-case",
                  supportsTools ? "text-primary" : "font-medium text-warning"
                )}
              >
                {supportsTools
                  ? "Appliquer à la discussion"
                  : "Indisponible avec ce modèle"}
              </span>
            </div>
            {skillItems.map((item) => {
              const flatIndex = flat.indexOf(item);
              return (
                <MentionItem
                  id={`${id}-option-${flatIndex}`}
                  isSelected={flatIndex === selectedIndex}
                  item={item}
                  key={`s-${item.id}`}
                  onSelect={onSelect}
                  supportsTools={supportsTools}
                />
              );
            })}
          </>
        )}

        {/* Section Plugins installés */}
        {showSection("plugin") && pluginItems.length > 0 && (
          <>
            <div className="px-4 py-2 bg-muted/40 border-t border-b border-border/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
              <span>Plugins</span>
              {!supportsTools && (
                <span className="text-[10px] font-medium normal-case text-warning">
                  Indisponible avec ce modèle
                </span>
              )}
            </div>
            {pluginItems.map((item) => {
              const flatIndex = flat.indexOf(item);
              return (
                <MentionItem
                  id={`${id}-option-${flatIndex}`}
                  isSelected={flatIndex === selectedIndex}
                  item={item}
                  key={`plugin-${item.id}`}
                  onSelect={onSelect}
                  supportsTools={supportsTools}
                />
              );
            })}
          </>
        )}

        {/* Section MCP */}
        {showSection("mcp") && mcpItems.length > 0 && (
          <>
            <div className="px-4 py-2 bg-muted/40 border-t border-b border-border/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
              <span>Serveurs MCP</span>
              {!supportsTools && (
                <span className="text-[10px] font-medium normal-case text-warning">
                  Indisponible avec ce modèle
                </span>
              )}
            </div>
            {mcpItems.map((item) => {
              const flatIndex = flat.indexOf(item);
              return (
                <MentionItem
                  id={`${id}-option-${flatIndex}`}
                  isSelected={flatIndex === selectedIndex}
                  item={item}
                  key={`mcp-${item.id}`}
                  onSelect={onSelect}
                  supportsTools={supportsTools}
                />
              );
            })}
          </>
        )}

        {/* Section Projets */}
        {showSection("project") ? (
          <>
            <div className="px-4 py-2 bg-muted/40 border-t border-b border-border/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
              <span>Projets (@)</span>
              {isLoadingProjects ? (
                <span className="text-[10px] normal-case tracking-normal font-normal">
                  Chargement…
                </span>
              ) : null}
            </div>
            {showNoProject ? (
              <div className="px-4 py-3 flex flex-col gap-2">
                <span className="text-[13px] text-muted-foreground">
                  Aucuns projets créés.
                </span>
                <Link
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline w-fit"
                  href="/projects"
                  onClick={() => _onClose()}
                >
                  <PlusIcon className="size-3.5" /> Créer un projet
                </Link>
              </div>
            ) : projectItems.length === 0 ? (
              <div className="px-4 py-2.5 text-[12px] text-muted-foreground/60">
                Aucun projet correspondant à “{query}”
              </div>
            ) : (
              projectItems.map((item) => {
                const flatIndex = flat.indexOf(item);
                return (
                  <MentionItem
                    id={`${id}-option-${flatIndex}`}
                    isSelected={flatIndex === selectedIndex}
                    item={item}
                    key={`p-${item.id}`}
                    onSelect={onSelect}
                  />
                );
              })
            )}
          </>
        ) : null}

        {/* Section Modèles d'Agents */}
        {showSection("agent") &&
        (agentItems.length > 0 || query.trim().length === 0) ? (
          <>
            <div className="px-4 py-2 mt-1 bg-muted/40 border-t border-b border-border/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <BotGlyph className="size-3.5" /> Modèles d&apos;Agents
            </div>
            {agentItems.length === 0 ? (
              <div className="px-4 py-2.5 text-[12px] text-muted-foreground/60 flex flex-col gap-1">
                <span>Aucun modèle d&apos;agent correspondant</span>
                <Link
                  className="text-primary hover:underline text-xs"
                  href="/agents"
                  onClick={() => _onClose()}
                >
                  Créer un modèle d&apos;agent →
                </Link>
              </div>
            ) : (
              agentItems.map((item) => {
                const flatIndex = flat.indexOf(item);
                return (
                  <MentionItem
                    id={`${id}-option-${flatIndex}`}
                    isSelected={flatIndex === selectedIndex}
                    item={item}
                    key={`ag-${item.id}`}
                    onSelect={onSelect}
                  />
                );
              })
            )}
          </>
        ) : null}

        {/* Section Commandes personnalisées */}
        {showSection("custom") && customCommandItems.length > 0 && (
          <>
            <div className="px-4 py-2 mt-1 bg-muted/40 border-t border-b border-border/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <SquareSlashIcon className="size-3.5" /> Commandes personnalisées
            </div>
            {customCommandItems.map((item) => {
              const flatIndex = flat.indexOf(item);
              return (
                <MentionItem
                  id={`${id}-option-${flatIndex}`}
                  isSelected={flatIndex === selectedIndex}
                  item={item}
                  key={`cmd-${item.id}`}
                  onSelect={onSelect}
                />
              );
            })}
          </>
        )}
      </div>
    </CommandPopoverShell>
  );
}
