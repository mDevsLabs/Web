"use client";

import {
  CheckIcon,
  CopyIcon,
  Edit2Icon,
  MessageSquareTextIcon,
  MoreVerticalIcon,
  PinIcon,
  Trash2Icon,
} from "@mdevs/icons";
import { DEFAULT_AGENT_COLOR } from "@/components/agents/agent-presets";
import { ResourceCard } from "@/components/common/resource-card";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Agent } from "@/lib/db/schema";

export interface AgentCardProps {
  agent: Agent;
  isActive: boolean;
  onActivate: (agent: Agent) => void;
  onDelete: (agent: Agent) => void;
  onDuplicate: (agent: Agent) => void;
  onEdit: (agent: Agent) => void;
  onStartChat: (agent: Agent) => void;
  onTogglePin: (agent: Agent) => void;
}

export function AgentCard({
  agent,
  isActive,
  onActivate,
  onTogglePin,
  onEdit,
  onDuplicate,
  onDelete,
  onStartChat,
}: AgentCardProps) {
  const isPinned = Boolean((agent as any).pinned);
  const skillCount = (agent.skillIds as string[] | null)?.length ?? 0;
  const mcpCount = (agent.mcpServerIds as string[] | null)?.length ?? 0;
  const fileCount = (agent.cloudFileUrls as string[] | null)?.length ?? 0;
  const starterPromptCount = (agent as any).starterPrompts?.length ?? 0;
  const hasModelParams =
    (agent as any).temperature !== null ||
    (agent as any).topP !== null ||
    (agent as any).maxTokens !== null;

  return (
    <ResourceCard
      body={
        <div className="mb-3 flex-1 overflow-hidden rounded-xl border border-border/30 bg-muted/30 p-2.5">
          <p className="line-clamp-3 break-words font-mono text-xs leading-relaxed text-muted-foreground/90">
            {agent.instructions}
          </p>
        </div>
      }
      color={agent.color || DEFAULT_AGENT_COLOR}
      description={agent.description || "Aucune description"}
      descriptionClassName="truncate"
      footer={
        <>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="max-w-[180px] truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">
              {(agent as any).defaultModelId}
            </span>
            {skillCount > 0 && (
              <span className="rounded bg-muted px-1.5 py-0.5">
                Skills {skillCount}
              </span>
            )}
            {mcpCount > 0 && (
              <span className="rounded bg-info/10 px-1.5 py-0.5 text-info">
                MCP {mcpCount}
              </span>
            )}
            {fileCount > 0 && (
              <span className="rounded bg-warning/10 px-1.5 py-0.5 text-warning">
                Fichiers {fileCount}
              </span>
            )}
            {hasModelParams && (
              <span className="rounded bg-info/10 px-1.5 py-0.5 text-info">
                Params modèle
              </span>
            )}
            {starterPromptCount > 0 && (
              <span className="rounded bg-success/10 px-1.5 py-0.5 text-success">
                Démarrage {starterPromptCount}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              className="min-h-11 flex-1 gap-1.5 text-xs sm:min-h-7 sm:h-7"
              onClick={() => onStartChat(agent)}
              size="sm"
              variant="default"
            >
              <MessageSquareTextIcon className="size-3.5" />
              <span>Discuter</span>
            </Button>
            <Button
              className="min-h-11 text-xs sm:min-h-7 sm:h-7"
              onClick={() => onActivate(agent)}
              size="sm"
              variant={isActive ? "secondary" : "outline"}
            >
              {isActive ? "Activé" : "Activer"}
            </Button>
          </div>
        </>
      }
      highlightClassName={
        isActive
          ? "border-foreground/30 ring-1 ring-foreground/10 bg-foreground/[0.03]"
          : "border-border/60 hover:border-border"
      }
      icon={agent.icon}
      menu={
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              aria-label={`Actions pour l'agent ${agent.name}`}
              className="-mr-2 -mt-2 size-11 p-0 text-muted-foreground hover:text-foreground sm:m-0 sm:size-7"
              variant="ghost"
            >
              <MoreVerticalIcon className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem
              className="gap-2 cursor-pointer text-xs"
              onClick={() => onActivate(agent)}
            >
              <CheckIcon className="size-3.5" />
              Activer (global)
            </DropdownMenuItem>
            <DropdownMenuItem
              className="gap-2 cursor-pointer text-xs"
              onClick={() => onTogglePin(agent)}
            >
              <PinIcon className="size-3.5" />
              {isPinned ? "Désépingler" : "Épingler"}
            </DropdownMenuItem>
            <DropdownMenuItem
              className="gap-2 cursor-pointer text-xs"
              onClick={() => onEdit(agent)}
            >
              <Edit2Icon className="size-3.5" />
              Modifier
            </DropdownMenuItem>
            <DropdownMenuItem
              className="gap-2 cursor-pointer text-xs"
              onClick={() => onDuplicate(agent)}
            >
              <CopyIcon className="size-3.5" />
              Dupliquer
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="gap-2 cursor-pointer text-xs text-destructive focus:text-destructive"
              onClick={() => onDelete(agent)}
            >
              <Trash2Icon className="size-3.5" />
              Supprimer
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
      title={agent.name}
      titleBadges={
        <>
          {isPinned && (
            <PinIcon className="size-3 shrink-0 text-muted-foreground" />
          )}
          {isActive && (
            <span className="rounded-full bg-foreground px-1.5 py-0.5 text-[10px] text-background">
              Actif
            </span>
          )}
        </>
      }
    />
  );
}
