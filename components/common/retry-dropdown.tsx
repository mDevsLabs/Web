"use client";

import { ChevronDownIcon, Loader2Icon, RefreshCwIcon } from "@mdevs/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  REGENERATE_VARIANT_OPTIONS,
  type RegenerateVariant,
} from "@/lib/ai/regenerate-variant";
import { cn } from "@/lib/utils";

export type RetryDropdownProps = {
  align?: "start" | "center" | "end";
  /** Rendu sous-menu (`DropdownMenuSub`) à intégrer dans un menu « … » existant. */
  asSubmenu?: boolean;
  className?: string;
  disabled?: boolean;
  label?: string;
  loading?: boolean;
  onSelect: (variant: RegenerateVariant) => void;
  /** Variante visuelle du déclencheur. */
  variant?: "icon" | "button" | "link" | "dark";
};

/**
 * Menu déroulant partagé pour toutes les régénérations de réponses IA :
 * « Réessayer », « Plus court » et « Plus long ».
 */
export function RetryDropdown({
  align = "start",
  asSubmenu = false,
  className,
  disabled = false,
  label = "Réessayer",
  loading = false,
  onSelect,
  variant = "icon",
}: RetryDropdownProps) {
  const items = REGENERATE_VARIANT_OPTIONS.map((option) => (
    <DropdownMenuItem
      disabled={disabled || loading}
      key={option.id}
      onClick={() => onSelect(option.id)}
    >
      <div className="flex flex-col gap-0.5">
        <span className="text-xs font-medium">{option.label}</span>
        <span className="text-[11px] text-muted-foreground">
          {option.description}
        </span>
      </div>
    </DropdownMenuItem>
  ));

  if (asSubmenu) {
    return (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger disabled={disabled || loading}>
          {loading ? (
            <Loader2Icon className="size-4 animate-spin" />
          ) : (
            <RefreshCwIcon className="size-4" />
          )}
          <span>{label}</span>
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="w-56">
          {items}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label={label}
          className={cn(
            variant === "icon" &&
              "inline-flex h-7 items-center gap-0.5 rounded-md px-1 text-muted-foreground/75 transition-colors hover:bg-muted/40 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40",
            variant === "button" &&
              "inline-flex items-center gap-1 rounded-md border border-border/60 bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40",
            variant === "link" &&
              "inline-flex shrink-0 items-center gap-1 text-xs font-semibold underline underline-offset-2 transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-40",
            variant === "dark" &&
              "inline-flex items-center gap-1 p-1 text-xs text-zinc-300 transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-40",
            className
          )}
          disabled={disabled || loading}
          title={label}
          type="button"
        >
          {loading ? (
            <Loader2Icon className="size-3.5 animate-spin" />
          ) : (
            <RefreshCwIcon className="size-3.5" />
          )}
          {variant === "icon" ? null : <span>{label}</span>}
          <ChevronDownIcon className="size-3 opacity-70" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-56">
        {items}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
