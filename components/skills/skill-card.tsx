"use client";

import {
  CopyIcon,
  CpuIcon,
  DownloadIcon,
  Edit2Icon,
  HistoryIcon,
  MoreVerticalIcon,
  PinIcon,
  PinOffIcon,
  Share2Icon,
  Trash2Icon,
  WrenchIcon,
} from "@mdevs/icons";
import { ResourceCard } from "@/components/common/resource-card";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TOOLS_META } from "@/lib/ai/tools/config";
import type { Skill } from "@/lib/db/schema";
import { cn } from "@/lib/utils";

export function SkillCard({
  skill,
  onTogglePin,
  onEdit,
  onDuplicate,
  onOpenVersions,
  onShare,
  onExport,
  onDeleteRequest,
}: {
  skill: Skill;
  onTogglePin: (s: Skill) => void;
  onEdit: (s: Skill) => void;
  onDuplicate: (s: Skill) => void;
  onOpenVersions: (s: Skill) => void;
  onShare: (s: Skill) => void;
  onExport: (s: Skill) => void;
  onDeleteRequest: (s: Skill) => void;
}) {
  const skillTools = (skill.tools as string[]) || [];
  const skillParams = (skill.parameters as any[]) || [];

  return (
    <ResourceCard
      body={
        <div className="no-scrollbar mb-3 min-h-[68px] max-h-28 flex-1 overflow-y-auto rounded-xl border border-border/30 bg-muted/30 p-2.5">
          <p className="break-words whitespace-pre-wrap font-mono text-xs leading-relaxed text-muted-foreground/90">
            {skill.instructions}
          </p>
        </div>
      }
      color={skill.color || "#6366f1"}
      description={skill.description || "Aucune description"}
      footer={
        <>
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <div className="flex flex-wrap items-center gap-1.5">
              {skillTools.length > 0 ? (
                skillTools.map((t) => {
                  const label =
                    t === "mcp" ? "Outils MCP" : (TOOLS_META[t]?.label ?? t);
                  return (
                    <span
                      className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[10.5px] font-medium text-foreground"
                      key={t}
                    >
                      <WrenchIcon className="size-2.5 text-foreground/70" />
                      {label}
                    </span>
                  );
                })
              ) : (
                <span className="italic text-muted-foreground/60">
                  Aucun outil spécifique
                </span>
              )}
              {skillTools.includes("mcp") &&
                Array.isArray((skill as any).mcpServerIds) &&
                (skill as any).mcpServerIds.length > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-border/50 bg-muted px-1.5 py-0.5 text-[10.5px] font-medium text-foreground">
                    <CpuIcon className="size-2.5" />
                    {(skill as any).mcpServerIds.length} MCP
                  </span>
                )}
            </div>
            <div className="flex items-center gap-2">
              {skillParams.length > 0 && (
                <span className="shrink-0 text-[11px] text-muted-foreground">
                  {skillParams.length} param(s)
                </span>
              )}
              {(skill as any).mcpServerIds?.length > 0 && (
                <span className="text-[10px] text-muted-foreground">
                  {Object.keys((skill as any).mcpToolFilter || {}).length} filtres
                </span>
              )}
            </div>
          </div>

          {Array.isArray(skill.tags) && skill.tags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              {skill.tags.map((t) => (
                <span className="text-[10px] text-muted-foreground/70" key={t}>
                  #{t}
                </span>
              ))}
            </div>
          )}
        </>
      }
      highlightClassName={
        skill.pinned
          ? "border-warning/40 bg-warning/[0.03]"
          : "border-border/60 hover:border-border"
      }
      icon={skill.icon}
      menu={
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              aria-label={`Actions pour la skill ${skill.name}`}
              className="-mr-2 -mt-2 size-11 p-0 text-muted-foreground hover:text-foreground sm:m-0 sm:size-7"
              variant="ghost"
            >
              <MoreVerticalIcon className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem
              className="gap-2 cursor-pointer text-xs"
              onClick={() => onTogglePin(skill)}
            >
              {skill.pinned ? (
                <>
                  <PinOffIcon className="size-3.5" />
                  <span>Désépingler</span>
                </>
              ) : (
                <>
                  <PinIcon className="size-3.5 text-warning" />
                  <span>Épingler en haut</span>
                </>
              )}
            </DropdownMenuItem>
            <DropdownMenuItem
              className="gap-2 cursor-pointer text-xs"
              onClick={() => onEdit(skill)}
            >
              <Edit2Icon className="size-3.5" />
              <span>Modifier / Renommer</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className="gap-2 cursor-pointer text-xs"
              onClick={() => onDuplicate(skill)}
            >
              <CopyIcon className="size-3.5" />
              <span>Dupliquer</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className="gap-2 cursor-pointer text-xs"
              onClick={() => onOpenVersions(skill)}
            >
              <HistoryIcon className="size-3.5" />
              <span>Historique des versions</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className="gap-2 cursor-pointer text-xs"
              onClick={() => onShare(skill)}
            >
              <Share2Icon className="size-3.5" />
              <span>Partager</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className="gap-2 cursor-pointer text-xs"
              onClick={() => onExport(skill)}
            >
              <DownloadIcon className="size-3.5" />
              <span>Exporter (.json)</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="gap-2 cursor-pointer text-xs text-destructive focus:text-destructive"
              onClick={() => onDeleteRequest(skill)}
            >
              <Trash2Icon className="size-3.5" />
              <span>Supprimer</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
      title={skill.name}
      titleBadges={
        skill.pinned ? (
          <PinIcon className="size-3 shrink-0 fill-warning text-warning" />
        ) : null
      }
    />
  );
}
