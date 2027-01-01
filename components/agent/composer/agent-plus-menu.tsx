"use client";

import { PlusIcon } from "@mdevs/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AGENT_COMPOSER_ACTIONS,
  type AgentComposerActionId,
  type AgentComposerAvailability,
  resolveComposerActionAvailability,
} from "@/lib/agent/ui/composer-actions";
import { cn } from "@/lib/utils";

// Menu « + » partagé par Agent, Plan et Chat : rendu à partir du registre
// AGENT_COMPOSER_ACTIONS. Ajouter une capacité se limite à une entrée dans le
// registre ; ce composant n'a pas à connaître les options une par une.
export function AgentPlusMenu({
  activeIds,
  availability,
  className,
  disabled,
  hasActiveSelection = false,
  onSelect,
  testId = "agent-plus-menu",
}: {
  activeIds?: Partial<Record<AgentComposerActionId, boolean>>;
  availability: AgentComposerAvailability;
  className?: string;
  disabled?: boolean;
  hasActiveSelection?: boolean;
  onSelect: (id: AgentComposerActionId) => void;
  testId?: string;
}) {
  const anyActive =
    hasActiveSelection ||
    Boolean(activeIds && Object.values(activeIds).some(Boolean));

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label="Ajouter un contexte ou une capacité"
          className={cn(
            "relative flex size-11 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 sm:size-8",
            anyActive && "bg-primary/10 text-primary",
            className
          )}
          data-testid={testId}
          disabled={disabled}
          type="button"
        >
          <PlusIcon className="size-5" />
          {anyActive ? (
            <span className="absolute top-0.5 right-0.5 size-2 rounded-full bg-primary ring-2 ring-background" />
          ) : null}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-72 max-w-[calc(100vw-1rem)]"
        collisionPadding={12}
        side="top"
      >
        <DropdownMenuLabel>
          {availability.mode === "chat"
            ? "Ajouter au message"
            : "Ajouter à la tâche"}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {AGENT_COMPOSER_ACTIONS.map((action) => {
          const { available, reason } = resolveComposerActionAvailability(
            action,
            availability
          );
          const isActive = Boolean(activeIds?.[action.id]);
          const Icon = action.icon;
          return (
            <DropdownMenuItem
              className={cn(
                "flex items-start gap-3",
                isActive && available && "bg-primary/10"
              )}
              disabled={!available}
              key={action.id}
              onSelect={() => onSelect(action.id)}
            >
              <Icon
                className={cn(
                  "mt-0.5 size-4",
                  isActive && available
                    ? "text-primary"
                    : "text-muted-foreground"
                )}
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center justify-between gap-2 text-sm font-medium">
                  <span>{action.label}</span>
                  {isActive && available ? (
                    <span className="rounded-full bg-primary px-1.5 py-0.5 text-[9px] font-semibold text-primary-foreground">
                      ACTIF
                    </span>
                  ) : null}
                </span>
                <span className="text-[11.5px] leading-snug text-muted-foreground">
                  {available ? action.description : reason}
                </span>
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
