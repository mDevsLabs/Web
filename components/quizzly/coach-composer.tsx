"use client";

import { PaperclipIcon, XIcon } from "@mdevs/icons";
import { Button, Spinner, Textarea } from "@mdevs/ui/primitives";
import type {
  ChangeEvent,
  ClipboardEvent,
  Dispatch,
  RefObject,
  SetStateAction,
} from "react";
import { toast } from "sonner";
import { VoiceRecorderButton } from "@/components/chat/input/voice-recorder-button";
import { AiSendIcon, AiStopIcon } from "@/components/common/ai-action-icons";
import type { CoachDonnees } from "@/components/quizzly/coach-parts";
import {
  COACH_IMAGE_CONTENT_TYPES,
  COACH_IMAGES_NON_SUPPORTEES,
  type CoachAttachment,
} from "@/lib/quizzly/coach";
import { cn } from "@/lib/utils";

/**
 * Sélecteur d'erreurs récentes et barre de saisie multimodale du coach Quizzly.
 */

export function CoachMissesPanel({
  enCours,
  misses,
  onClose,
  onExplain,
}: {
  enCours: boolean;
  misses: CoachDonnees["misses"];
  onClose: () => void;
  onExplain: (quizId: string, questionId: string) => void;
}) {
  return (
    <div className="border-t border-border bg-muted/40 p-4">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-bold text-foreground">
          Choisis une question à analyser :
        </span>
        <button
          className="text-xs text-muted-foreground hover:text-foreground"
          onClick={onClose}
          type="button"
        >
          Fermer
        </button>
      </div>
      {misses.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Fais un quiz pour que je puisse analyser tes erreurs.
        </p>
      ) : (
        <ul className="flex max-h-40 flex-col gap-2 overflow-auto">
          {misses.map((erreur) => (
            <li key={`${erreur.quizId}:${erreur.questionId}`}>
              <button
                className="flex w-full flex-col gap-1 rounded-2xl border border-border bg-card p-2.5 text-left transition-all hover:border-q-level/60 hover:bg-q-level/10"
                disabled={enCours}
                onClick={() => onExplain(erreur.quizId, erreur.questionId)}
                type="button"
              >
                <span className="text-[10px] font-bold text-q-level">
                  {[erreur.subjectLabel, erreur.quizTitle]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span className="text-xs font-medium text-foreground">
                  {erreur.question}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function CoachComposerForm({
  brouillon,
  complet,
  courant,
  enCours,
  envoiFichier,
  fileInputRef,
  hasStrictCaps,
  message,
  onFileChange,
  onPaste,
  onRemoveAttachment,
  onSetBrouillon,
  onSetMessage,
  onStop,
  onSubmit,
  piecesJointes,
  supporteImages,
  textareaRef,
}: {
  brouillon: string;
  complet: boolean;
  courant: string | null;
  enCours: boolean;
  envoiFichier: boolean;
  fileInputRef: RefObject<HTMLInputElement | null>;
  hasStrictCaps: boolean;
  message: string | null;
  onFileChange: (event: ChangeEvent<HTMLInputElement>) => Promise<void>;
  onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
  onRemoveAttachment: (index: number) => void;
  onSetBrouillon: Dispatch<SetStateAction<string>>;
  onSetMessage: (msg: string | null) => void;
  onStop: () => void;
  onSubmit: () => void;
  piecesJointes: CoachAttachment[];
  supporteImages: boolean;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}) {
  return (
    <form
      className="border-t border-border bg-card p-3 sm:p-4"
      onSubmit={(evenement) => {
        evenement.preventDefault();
        onSubmit();
      }}
    >
      <input
        accept={COACH_IMAGE_CONTENT_TYPES.join(",")}
        className="hidden"
        multiple
        onChange={(event) => {
          void onFileChange(event);
        }}
        ref={fileInputRef}
        type="file"
      />

      {piecesJointes.length > 0 ? (
        <div className="mb-2 flex flex-wrap gap-2">
          {piecesJointes.map((piece, idx) => (
            <div
              className="group relative overflow-hidden rounded-xl border border-border bg-muted"
              key={`${piece.url}-${idx}`}
            >
              <img
                alt={piece.name}
                className="size-16 object-cover"
                src={piece.url}
              />
              <button
                aria-label={`Retirer ${piece.name}`}
                className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-foreground/75 text-background transition-opacity hover:bg-foreground"
                onClick={() => onRemoveAttachment(idx)}
                type="button"
              >
                <XIcon className="size-3" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <div className="flex flex-col rounded-[28px] border border-border/60 bg-card/80 shadow-[inset_0_1px_0_var(--md-highlight),var(--md-shadow)] backdrop-blur-xl transition-all duration-200 focus-within:border-border/90 focus-within:shadow-[inset_0_1px_0_var(--md-highlight),0_4px_24px_-4px_oklch(0_0_0/0.14)]">
        <Textarea
          className="no-scrollbar max-h-36 min-h-[48px] w-full resize-none border-0 bg-transparent px-4 pt-3 pb-1.5 text-[15px] leading-relaxed text-foreground shadow-none placeholder:text-muted-foreground/45 focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 md:text-[13.5px]"
          disabled={enCours || complet}
          id="quizzly-coach-saisie"
          maxLength={2000}
          onChange={(evenement) => onSetBrouillon(evenement.target.value)}
          onKeyDown={(evenement) => {
            if (evenement.key === "Enter" && !evenement.shiftKey) {
              evenement.preventDefault();
              evenement.currentTarget.form?.requestSubmit();
            }
          }}
          onPaste={onPaste}
          placeholder="Poser une question à May"
          ref={textareaRef}
          rows={1}
          value={brouillon}
        />

        <div className="flex items-center justify-between gap-2 px-3 pt-0 pb-2.5">
          <div className="flex items-center gap-1">
            <button
              aria-label="Joindre une image"
              className={cn(
                "flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors",
                hasStrictCaps && !supporteImages
                  ? "text-muted-foreground/50 hover:text-destructive"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
              disabled={enCours || complet || envoiFichier}
              onClick={() => {
                if (hasStrictCaps && !supporteImages) {
                  onSetMessage(COACH_IMAGES_NON_SUPPORTEES);
                  toast.error(COACH_IMAGES_NON_SUPPORTEES);
                  return;
                }
                fileInputRef.current?.click();
              }}
              title={
                hasStrictCaps && !supporteImages
                  ? COACH_IMAGES_NON_SUPPORTEES
                  : "Joindre une image"
              }
              type="button"
            >
              {envoiFichier ? (
                <Spinner label="Chargement de l'image" />
              ) : (
                <PaperclipIcon className="size-4" />
              )}
            </button>
            <VoiceRecorderButton
              input={brouillon}
              setInput={onSetBrouillon}
              textareaRef={textareaRef}
            />
          </div>

          {enCours || courant !== null ? (
            <Button
              aria-label="Arrêter la génération"
              className="h-8 w-8 rounded-full bg-foreground p-1 text-background transition-all duration-200 hover:opacity-85 active:scale-95"
              onClick={onStop}
              title="Arrêter la génération"
              type="button"
            >
              <AiStopIcon className="size-3.5" />
            </Button>
          ) : (
            <Button
              aria-label="Envoyer le message"
              className={cn(
                "h-8 w-8 rounded-full p-0 transition-all duration-200",
                (brouillon.trim().length > 0 || piecesJointes.length > 0) &&
                  !complet &&
                  !envoiFichier
                  ? "cursor-pointer bg-foreground text-background hover:opacity-85 active:scale-95"
                  : "cursor-not-allowed bg-muted text-muted-foreground/25"
              )}
              disabled={
                complet ||
                envoiFichier ||
                (brouillon.trim().length === 0 && piecesJointes.length === 0)
              }
              size="sm"
              title="Envoyer le message"
              type="submit"
              variant="solid"
            >
              <AiSendIcon className="size-4" />
            </Button>
          )}
        </div>
      </div>

      {hasStrictCaps && !supporteImages ? (
        <p className="mt-1.5 text-center text-[11px] text-muted-foreground">
          {COACH_IMAGES_NON_SUPPORTEES}
        </p>
      ) : null}
      {complet ? (
        <p className="mt-2 text-center text-xs text-muted-foreground">
          Cette conversation est complète. Ouvre-en une nouvelle.
        </p>
      ) : null}
      {message ? (
        <p className="mt-2 text-center text-xs text-destructive">{message}</p>
      ) : null}
    </form>
  );
}
