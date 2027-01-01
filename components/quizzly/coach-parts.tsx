"use client";

import {
  CalendarClockIcon,
  FileTextIcon,
  GraduationCapIcon,
  HeartIcon,
  LightbulbIcon,
  MoreHorizontalIcon,
} from "@mdevs/icons";
import { Badge } from "@mdevs/ui/primitives";
import { motion } from "framer-motion";
import { MayAvatar } from "@/components/may/may-avatar";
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
        className="self-end rounded-lg p-1 text-[var(--bubble-outgoing-foreground)]/80 hover:bg-white/15 hover:text-[var(--bubble-outgoing-foreground)] transition-colors cursor-pointer"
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
        className="self-start rounded-lg p-1 text-muted-foreground hover:bg-q-level/10 hover:text-foreground transition-colors cursor-pointer"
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
    <div className="my-auto flex flex-col items-center justify-center px-4 py-6 text-center">
      <motion.div
        animate={{ opacity: 1, scale: 1 }}
        className="mb-4 flex items-center justify-center"
        initial={{ opacity: 0, scale: 0.85 }}
        transition={{ delay: 0.1, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      >
        <MayAvatar
          alt="May"
          mood={sheetId || sheetTitle ? "idee" : "coucou"}
          state="breathing"
          variant="onboarding"
        />
      </motion.div>

      <motion.h2
        animate={{ opacity: 1, y: 0 }}
        className="text-2xl font-bold tracking-tight text-foreground text-balance"
        initial={{ opacity: 0, y: 10 }}
        transition={{ delay: 0.1, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      >
        Écris une question, ou choisis une action.
      </motion.h2>
      <motion.p
        animate={{ opacity: 1, y: 0 }}
        className="mt-2 max-w-md text-sm text-muted-foreground"
        initial={{ opacity: 0, y: 10 }}
        transition={{ delay: 0.25, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      >
        Je connais ta classe, ta ligue, tes fiches et tes derniers quiz pour
        t'aider à progresser chaque jour !
      </motion.p>

      {sheetTitle && (
        <motion.div
          animate={{ opacity: 1, y: 0 }}
          initial={{ opacity: 0, y: 10 }}
          transition={{ delay: 0.3, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        >
          <Badge
            className="mt-3 inline-flex items-center gap-1.5 border border-q-level/30 bg-q-level/10 px-3 py-1 text-xs font-medium text-q-level"
            tone="accent"
          >
            <GraduationCapIcon className="size-3.5" />
            <span>Fiche active : {sheetTitle}</span>
          </Badge>
        </motion.div>
      )}

      {/* Boutons d'actions rapides */}
      <motion.div
        animate={{ opacity: 1, y: 0 }}
        className="mt-6 flex max-w-lg flex-wrap justify-center gap-2.5"
        initial={{ opacity: 0, y: 10 }}
        transition={{ delay: 0.35, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      >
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
      </motion.div>
    </div>
  );
}
