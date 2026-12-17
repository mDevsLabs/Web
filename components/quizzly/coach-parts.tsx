"use client";

import {
  CalendarClockIcon,
  FileTextIcon,
  GraduationCapIcon,
  HeartIcon,
  LightbulbIcon,
  MoreHorizontalIcon,
} from "@mdevs/icons";
import { Badge } from "@mdevs/ui";
import { Quizzy } from "@/components/quizzly/quizzy";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  COACH_IMAGE_CONTENT_TYPES,
  type CoachAttachment,
  type CoachIntent,
} from "@/lib/quizzly/coach";

export type Intention = CoachIntent;

export type Erreur = {
  givenOptions: string[];
  question: string;
  questionId: string;
  quizId: string;
  quizTitle: string;
  subjectLabel: string;
};

export type CoachDonnees = {
  effectiveModelId?: string;
  misses: Erreur[];
  modelId: string | null;
};

export type ConversationListe = {
  id: string;
  intent: string;
  pinned: boolean;
  title: string;
  updatedAt: string;
};

export type MessageFil = {
  attachments?: CoachAttachment[];
  createdAt: string;
  id: string;
  pinned: boolean;
  role: "assistant" | "user";
  text: string;
};

export const TYPES_IMAGES_ACCEPTES = new Set<string>(COACH_IMAGE_CONTENT_TYPES);

export type Fil = {
  conversation: ConversationListe;
  messages: MessageFil[];
};

export const MESSAGES_MAX = 80;

export function MenuActions({
  epingle,
  onEpingler,
  onExporter,
  onPartager,
  onRenommer,
}: {
  epingle: boolean;
  onEpingler: () => void;
  onExporter: () => void;
  onPartager: () => void;
  onRenommer: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Actions de la conversation"
        className="rounded-lg p-1 text-muted-foreground hover:bg-q-level/10 hover:text-foreground transition-colors"
        type="button"
      >
        <MoreHorizontalIcon className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onRenommer}>Renommer</DropdownMenuItem>
        <DropdownMenuItem onSelect={onEpingler}>
          {epingle ? "Désépingler" : "Épingler"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onExporter}>Exporter</DropdownMenuItem>
        <DropdownMenuItem onSelect={onPartager}>Partager</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function MenuMessageEleve({
  onCopier,
  onModifier,
}: {
  onCopier: () => void;
  onModifier: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Actions du message"
        className="self-end rounded-lg p-1 text-muted-foreground hover:bg-q-level/10 hover:text-foreground transition-colors"
        type="button"
      >
        <MoreHorizontalIcon className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onCopier}>Copier</DropdownMenuItem>
        <DropdownMenuItem onSelect={onModifier}>Modifier</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function MenuMessageIa({
  onCopier,
  onExporter,
  onModifier,
  onPartager,
}: {
  onCopier: () => void;
  onExporter: () => void;
  onModifier: () => void;
  onPartager: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Actions du message"
        className="self-start rounded-lg p-1 text-muted-foreground hover:bg-q-level/10 hover:text-foreground transition-colors"
        type="button"
      >
        <MoreHorizontalIcon className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem onSelect={onCopier}>Copier</DropdownMenuItem>
        <DropdownMenuItem onSelect={onPartager}>Partager</DropdownMenuItem>
        <DropdownMenuItem onSelect={onModifier}>Modifier</DropdownMenuItem>
        <DropdownMenuItem onSelect={onExporter}>Exporter</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function CoachEmptyState({
  demander,
  setMontrerErreurs,
  sheetId,
  sheetTitle,
}: {
  demander: (opts: {
    intent?: Intention;
    sheetId?: string;
    sheetTitle?: string;
    text?: string;
  }) => Promise<void> | void;
  setMontrerErreurs: (value: boolean) => void;
  sheetId: string | null | undefined;
  sheetTitle: string | null | undefined;
}) {
  return (
    <div className="my-auto flex flex-col items-center justify-center py-6 text-center">
      {/* Mascotte Quizzy WebP transparente adaptée au thème clair et sombre */}
      <div className="relative mb-3 flex items-center justify-center">
        <Quizzy className="size-36 sm:size-40" pose="cheer" taille="score" />
      </div>

      <h2 className="text-xl font-semibold text-foreground">
        Écris une question, ou choisis une action.
      </h2>
      <p className="mt-1 max-w-sm text-xs text-muted-foreground">
        Je connais ta classe, ta ligue, tes fiches et tes derniers quiz pour
        t'aider à progresser chaque jour !
      </p>

      {sheetTitle && (
        <Badge
          className="mt-3 inline-flex items-center gap-1.5 border border-q-level/30 bg-q-level/10 px-3 py-1 text-xs font-medium text-q-level"
          tone="accent"
        >
          <GraduationCapIcon className="size-3.5" />
          <span>Fiche active : {sheetTitle}</span>
        </Badge>
      )}

      {/* Boutons d'actions rapides */}
      <div className="mt-6 flex max-w-lg flex-wrap justify-center gap-2.5">
        <button
          className="flex min-h-11 items-center gap-2 rounded-2xl border border-border bg-card px-4 py-2.5 text-xs font-medium text-foreground transition-colors hover:border-q-level/60 hover:bg-q-level/10 active:scale-95"
          onClick={() => {
            setMontrerErreurs(true);
          }}
          type="button"
        >
          <LightbulbIcon className="size-4 text-warning" />
          <span>Expliquer mon erreur</span>
        </button>

        <button
          className="flex min-h-11 items-center gap-2 rounded-2xl border border-border bg-card px-4 py-2.5 text-xs font-medium text-foreground transition-colors hover:border-q-level/60 hover:bg-q-level/10 active:scale-95"
          onClick={() => {
            setMontrerErreurs(false);
            void demander({ intent: "summary" });
          }}
          type="button"
        >
          <FileTextIcon className="size-4 text-q-level" />
          <span>Résumer mes apprentissages</span>
        </button>

        <button
          className="flex min-h-11 items-center gap-2 rounded-2xl border border-border bg-card px-4 py-2.5 text-xs font-medium text-foreground transition-colors hover:border-q-level/60 hover:bg-q-level/10 active:scale-95"
          onClick={() => {
            setMontrerErreurs(false);
            void demander({ intent: "weekly_plan" });
          }}
          type="button"
        >
          <CalendarClockIcon className="size-4 text-info" />
          <span>Plan de révision hebdo</span>
        </button>

        <button
          className="flex min-h-11 items-center gap-2 rounded-2xl border border-border bg-card px-4 py-2.5 text-xs font-medium text-foreground transition-colors hover:border-q-level/60 hover:bg-q-level/10 active:scale-95"
          onClick={() => {
            setMontrerErreurs(false);
            void demander({ intent: "encourage" });
          }}
          type="button"
        >
          <HeartIcon className="size-4 fill-q-heart text-q-heart" />
          <span>M'encourager</span>
        </button>

        {sheetTitle && (
          <button
            className="flex min-h-11 items-center gap-2 rounded-2xl border border-q-level/40 bg-q-level/10 px-4 py-2.5 text-xs font-medium text-q-level transition-colors hover:bg-q-level/20 active:scale-95"
            onClick={() => {
              setMontrerErreurs(false);
              void demander({
                intent: "chat",
                sheetId: sheetId ?? undefined,
                sheetTitle: sheetTitle ?? undefined,
                text: `Peux-tu m'expliquer en détail les points essentiels de la fiche de révision "${sheetTitle}" et me poser 2 questions d'entraînement ?`,
              });
            }}
            type="button"
          >
            <GraduationCapIcon className="size-4" />
            <span>Réviser cette fiche</span>
          </button>
        )}
      </div>
    </div>
  );
}
