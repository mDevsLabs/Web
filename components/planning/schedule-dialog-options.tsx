"use client";

import { CheckCircle2Icon, CloudIcon, XIcon } from "@mdevs/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  SCHEDULE_TOOL_MODE_META,
  SCHEDULE_TOOL_MODES,
  type ScheduleToolMode,
} from "@/lib/planning/tool-mode";
import { cn } from "@/lib/utils";
import { TOOL_MODE_ICONS } from "./schedule-dialog-parts";

export function ScheduleToolsFilesAndInstructions({
  baseId,
  cloudFileNames,
  cloudFileUrls,
  customInstructions,
  onChangeCustomInstructions,
  onChangeToolMode,
  onOpenCloudPicker,
  onRemoveCloudFile,
  toolMode,
}: {
  baseId: string;
  cloudFileNames: Record<string, string>;
  cloudFileUrls: string[];
  customInstructions: string;
  onChangeCustomInstructions: (val: string) => void;
  onChangeToolMode: (mode: ScheduleToolMode) => void;
  onOpenCloudPicker: () => void;
  onRemoveCloudFile: (index: number, url: string) => void;
  toolMode: ScheduleToolMode;
}) {
  return (
    <>
      <div>
        <span
          className="text-xs font-semibold text-muted-foreground"
          id={`${baseId}-tools-label`}
        >
          Outils disponibles pour l'exécution
        </span>
        <fieldset
          aria-labelledby={`${baseId}-tools-label`}
          className="m-0 mt-1.5 grid min-w-0 gap-2 border-0 p-0 sm:grid-cols-3"
        >
          {SCHEDULE_TOOL_MODES.map((mode) => {
            const meta = SCHEDULE_TOOL_MODE_META[mode];
            const Icon = TOOL_MODE_ICONS[mode];
            const active = toolMode === mode;
            return (
              <button
                aria-pressed={active}
                className={cn(
                  "flex flex-col items-start gap-1.5 rounded-xl border p-2.5 text-left transition",
                  active
                    ? "border-primary bg-primary/10"
                    : "border-border/60 bg-background hover:bg-muted/50"
                )}
                key={mode}
                onClick={() => onChangeToolMode(mode)}
                type="button"
              >
                <span className="flex w-full items-center gap-1.5">
                  <Icon
                    className={cn(
                      "size-3.5 shrink-0",
                      active ? "text-primary" : "text-muted-foreground"
                    )}
                  />
                  <span
                    className={cn(
                      "text-xs font-semibold",
                      active ? "text-primary" : "text-foreground"
                    )}
                  >
                    {meta.label}
                  </span>
                  {active && (
                    <CheckCircle2Icon className="ml-auto size-3.5 text-primary" />
                  )}
                </span>
                <span className="text-[11px] leading-snug text-muted-foreground">
                  {meta.description}
                </span>
              </button>
            );
          })}
        </fieldset>
      </div>

      <div>
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <CloudIcon className="size-3.5" />
            Fichiers de la bibliothèque
          </span>
          <span className="text-[11px] text-muted-foreground">
            {cloudFileUrls.length}/10
          </span>
        </div>
        <Button
          className="mt-1 min-h-11 w-full border border-dashed border-border/60 bg-muted/40 text-[12px] text-muted-foreground hover:bg-muted/70"
          disabled={cloudFileUrls.length >= 10}
          onClick={onOpenCloudPicker}
          type="button"
          variant="ghost"
        >
          <CloudIcon className="mr-1.5 size-3.5" />
          Depuis la bibliothèque
        </Button>
        {cloudFileUrls.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1.5">
            {cloudFileUrls.map((url, i) => {
              const fileLabel =
                cloudFileNames[url] || url.split("/").pop() || url;
              return (
                <span
                  className="inline-flex max-w-[240px] items-center gap-1 rounded-full border border-border/40 bg-muted py-1 pl-2.5 pr-1 text-[11px]"
                  key={url}
                >
                  <CloudIcon className="size-2.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{fileLabel}</span>
                  <button
                    aria-label={`Retirer le fichier ${fileLabel}`}
                    className="-my-2 -mr-1 flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-muted-foreground/20"
                    onClick={() => onRemoveCloudFile(i, url)}
                    type="button"
                  >
                    <XIcon className="size-3" />
                  </button>
                </span>
              );
            })}
          </div>
        )}
      </div>

      <div>
        <Label
          className="text-xs font-semibold text-muted-foreground"
          htmlFor={`${baseId}-instructions`}
        >
          Consignes personnalisées (optionnel)
        </Label>
        <Input
          className="mt-1 text-sm"
          id={`${baseId}-instructions`}
          onChange={(e) => onChangeCustomInstructions(e.target.value)}
          placeholder="Ex. : réponds en trois puces, sans préambule."
          value={customInstructions}
        />
      </div>
    </>
  );
}
