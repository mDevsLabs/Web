"use client";

import {
  BlocksIcon,
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleSlashIcon,
  ClockIcon,
  Loader2Icon,
  MessagesSquareIcon,
  RepeatIcon,
  SparklesIcon,
  WandSparklesIcon,
} from "@mdevs/icons";
import { Button } from "@/components/ui/button";
import type { Agent, ScheduledMessage } from "@/lib/db/schema";

// Icône associée à chaque mode d'outils (cf. lib/planning/tool-mode).
export const TOOL_MODE_ICONS = {
  auto: WandSparklesIcon,
  none: CircleSlashIcon,
  plugins: BlocksIcon,
} as const;

/** Les trois étapes de la création. L'ordre est celui des questions. */
export const STEPS = [
  { id: "quoi", label: "Quoi" },
  { id: "quand", label: "Quand" },
  { id: "comment", label: "Options" },
] as const;

export type StepId = (typeof STEPS)[number]["id"];

/**
 * Modèles de départ : ils remplissent le titre, la consigne et la répétition.
 * Ce sont des points de départ, pas des prescriptions — tout reste modifiable.
 */
export const TEMPLATES: Array<{
  id: string;
  label: string;
  title: string;
  prompt: string;
  recurrence: "none" | "daily" | "weekly" | "monthly";
  icon: typeof SparklesIcon;
}> = [
  {
    icon: SparklesIcon,
    id: "veille",
    label: "Veille du matin",
    prompt:
      "Génère un résumé complet des actualités technologiques et IA d'aujourd'hui, avec les sources.",
    recurrence: "daily",
    title: "Veille IA du matin",
  },
  {
    icon: MessagesSquareIcon,
    id: "recap",
    label: "Récap de projet",
    prompt:
      "Résume les décisions prises cette semaine et liste les prochaines étapes concrètes.",
    recurrence: "weekly",
    title: "Récap hebdomadaire du projet",
  },
  {
    icon: ClockIcon,
    id: "relance",
    label: "Relance d'une tâche",
    prompt:
      "Vérifie l'état de la tâche en cours et rappelle ce qu'il reste à faire.",
    recurrence: "none",
    title: "Relance de la tâche",
  },
  {
    icon: RepeatIcon,
    id: "bilan",
    label: "Bilan mensuel",
    prompt:
      "Dresse le bilan du mois : ce qui a été livré, ce qui a glissé, et ce qu'il faut ajuster.",
    recurrence: "monthly",
    title: "Bilan mensuel",
  },
];

export interface ScheduleDialogProps {
  agents: Agent[];
  initialData?: ScheduledMessage | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

/** « YYYY-MM-DDTHH:mm » en heure locale, format attendu par `datetime-local`. */
export function toLocalInput(date: Date): string {
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function ScheduleSummaryFooter({
  agentName,
  goNext,
  goPrevious,
  hasInitialData,
  isSubmitting,
  onClose,
  recurrenceLabel,
  scheduledAt,
  step,
  stepIndex,
  title,
}: {
  agentName: string | null | undefined;
  goNext: () => void;
  goPrevious: () => void;
  hasInitialData: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  recurrenceLabel: string;
  scheduledAt: string;
  step: StepId;
  stepIndex: number;
  title: string;
}) {
  const initialData = hasInitialData;
  return (
    <>
      {/* Bande de synthèse : ce qui va être créé, en une phrase. */}
      <div className="surface-muted flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        <span className="font-medium text-foreground">
          {title.trim() || "Sans titre"}
        </span>
        <span className="flex items-center gap-1">
          <CalendarIcon className="size-3" />
          {scheduledAt
            ? new Date(scheduledAt).toLocaleString("fr-FR", {
                day: "2-digit",
                hour: "2-digit",
                minute: "2-digit",
                month: "short",
              })
            : "date à définir"}
        </span>
        <span className="flex items-center gap-1">
          <RepeatIcon className="size-3" />
          {recurrenceLabel}
        </span>
        <span className="flex items-center gap-1">
          <SparklesIcon className="size-3" />
          {agentName ?? "mAI Standard"}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <Button
          disabled={stepIndex === 0 || isSubmitting}
          onClick={goPrevious}
          type="button"
          variant="outline"
        >
          <ChevronLeftIcon className="mr-1 size-4" />
          Précédent
        </Button>

        <div className="flex items-center gap-2">
          <Button
            disabled={isSubmitting}
            onClick={onClose}
            type="button"
            variant="ghost"
          >
            Annuler
          </Button>
          {step === "comment" ? (
            <Button disabled={isSubmitting} type="submit">
              {isSubmitting ? (
                <>
                  <Loader2Icon className="mr-2 size-4 animate-spin" />
                  Enregistrement...
                </>
              ) : initialData ? (
                "Sauvegarder"
              ) : (
                "Planifier l'envoi"
              )}
            </Button>
          ) : (
            <Button onClick={goNext} type="button">
              Suivant
              <ChevronRightIcon className="ml-1 size-4" />
            </Button>
          )}
        </div>
      </div>
    </>
  );
}
