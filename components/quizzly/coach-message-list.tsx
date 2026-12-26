"use client";

import { PinIcon } from "@mdevs/icons";
import type { RefObject } from "react";
import { MessageResponse } from "@/components/ai-elements/message";
import { Shimmer } from "@/components/ai-elements/shimmer";
import {
  computeMessageGroupPosition,
  formatCenteredTimestamp,
  MessageBubble,
  shouldShowCenteredTimestamp,
  shouldShowMessageTail,
} from "@/components/common/message-bubble";
import { MayAvatar } from "@/components/may/may-avatar";
import {
  CoachEmptyState,
  type Intention,
  MenuMessageEleve,
  MenuMessageIa,
  type MessageFil,
} from "@/components/quizzly/coach-parts";
import type { CoachAttachment } from "@/lib/quizzly/coach";
import {
  markdownMessage,
  nomFichierCoach,
  telechargerMarkdown,
} from "@/lib/quizzly/coach-share";
import { cn } from "@/lib/utils";

/**
 * Zone d'affichage des messages, épingles et streaming en direct du coach Quizzly.
 */
export function CoachMessageList({
  affiches,
  basRef,
  courant,
  demander,
  epingles,
  onCopyText,
  onPatchMessage,
  onSetMontrerErreurs,
  onSetRenommage,
  onShare,
  renommage,
  sheetId,
  sheetTitle,
}: {
  affiches: MessageFil[];
  basRef: RefObject<HTMLDivElement | null>;
  courant: string | null;
  demander: (params: {
    attachments?: CoachAttachment[];
    conversationId?: string;
    intent?: Intention;
    questionId?: string;
    quizId?: string;
    sheetId?: string;
    sheetTitle?: string;
    text?: string;
  }) => Promise<void>;
  epingles: MessageFil[];
  onCopyText: (texte: string) => Promise<void>;
  onPatchMessage: (id: string, corps: { text: string }) => Promise<void>;
  onSetMontrerErreurs: (value: boolean) => void;
  onSetRenommage: (
    value: { id: string; kind: "conversation" | "message"; text: string } | null
  ) => void;
  onShare: (titre: string, texte: string) => Promise<void>;
  renommage: {
    id: string;
    kind: "conversation" | "message";
    text: string;
  } | null;
  sheetId?: string | null;
  sheetTitle?: string | null;
}) {
  const groupable = affiches.map((item) => ({
    authorKey: item.role,
    createdAt: item.createdAt || null,
  }));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-x-hidden overflow-y-auto bg-background p-4 sm:p-6">
      {epingles.length > 0 ? (
        <div className="mb-3 flex flex-col gap-1 rounded-2xl border border-warning/30 bg-warning/10 px-4 py-2.5 text-xs">
          {epingles.map((entree) => (
            <p className="truncate font-medium text-foreground" key={entree.id}>
              <PinIcon className="mr-1.5 inline size-3 text-warning" />
              {entree.text}
            </p>
          ))}
        </div>
      ) : null}

      {affiches.length === 0 && courant === null ? (
        <CoachEmptyState
          demander={demander}
          setMontrerErreurs={onSetMontrerErreurs}
          sheetId={sheetId}
          sheetTitle={sheetTitle}
        />
      ) : null}

      {affiches.map((bulle, index) => {
        const isUser = bulle.role === "user";
        const prevBulle = index > 0 ? affiches[index - 1] : null;
        const showTimestamp = shouldShowCenteredTimestamp(
          prevBulle?.createdAt || null,
          bulle.createdAt || null
        );
        const groupPosition = computeMessageGroupPosition(groupable, index);
        const showTail = shouldShowMessageTail(groupPosition);
        const showAvatar = !isUser && showTail && courant === null;
        const edition =
          renommage?.kind === "message" && renommage.id === bulle.id;
        const imagesBulle = bulle.attachments ?? [];

        return (
          <div className={showTail ? "mb-2" : "mb-0.5"} key={bulle.id}>
            {showTimestamp ? (
              <div className="flex justify-center pt-3 pb-2">
                <span className="text-[11px] font-medium text-muted-foreground">
                  {formatCenteredTimestamp(bulle.createdAt)}
                </span>
              </div>
            ) : null}
            <div
              className={cn(
                "flex items-end gap-2",
                isUser
                  ? "justify-end animate-[fade-up_0.25s_cubic-bezier(0.22,1,0.36,1)]"
                  : "justify-start message-fade-in"
              )}
            >
              {isUser ? null : (
                <div className="flex size-7 shrink-0 items-end justify-center pb-0.5">
                  {showAvatar ? (
                    <MayAvatar
                      alt="May"
                      mood={sheetId || sheetTitle ? "idee" : undefined}
                      variant="message"
                    />
                  ) : null}
                </div>
              )}
              <MessageBubble
                className="flex max-w-[82%] flex-col gap-2 px-3.5 py-2.5 text-sm shadow-xs"
                direction={isUser ? "outgoing" : "incoming"}
                position={groupPosition}
              >
                {imagesBulle.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {imagesBulle.map((piece) => (
                      <a
                        className="block overflow-hidden rounded-xl border border-border/40 bg-background/10"
                        href={piece.url}
                        key={`${bulle.id}-${piece.url}`}
                        rel="noreferrer"
                        target="_blank"
                      >
                        <img
                          alt={piece.name}
                          className="max-h-48 max-w-56 object-cover"
                          src={piece.url}
                        />
                      </a>
                    ))}
                  </div>
                ) : null}
                {edition ? (
                  <form
                    className="flex flex-col gap-2"
                    onSubmit={(evenement) => {
                      evenement.preventDefault();
                      void onPatchMessage(bulle.id, {
                        text: renommage.text,
                      });
                    }}
                  >
                    <textarea
                      className="field-input min-h-20 bg-background text-xs text-foreground"
                      maxLength={isUser ? 2000 : 8000}
                      onChange={(evenement) =>
                        onSetRenommage({
                          id: bulle.id,
                          kind: "message",
                          text: evenement.target.value,
                        })
                      }
                      value={renommage.text}
                    />
                    <button
                      className="rounded-xl bg-background px-3 py-1 text-xs font-bold text-foreground"
                      type="submit"
                    >
                      Enregistrer
                    </button>
                  </form>
                ) : isUser ? (
                  <p className="whitespace-pre-wrap leading-relaxed">
                    {bulle.text}
                  </p>
                ) : (
                  <MessageResponse className="text-sm leading-relaxed">
                    {bulle.text}
                  </MessageResponse>
                )}
                {bulle.id === "epilogue" ? null : isUser ? (
                  <MenuMessageEleve
                    onCopier={() => {
                      void onCopyText(bulle.text);
                    }}
                    onModifier={() =>
                      onSetRenommage({
                        id: bulle.id,
                        kind: "message",
                        text: bulle.text,
                      })
                    }
                  />
                ) : (
                  <MenuMessageIa
                    onCopier={() => {
                      void onCopyText(bulle.text);
                    }}
                    onExporter={() => {
                      telechargerMarkdown(
                        nomFichierCoach("may"),
                        markdownMessage(bulle)
                      );
                    }}
                    onModifier={() =>
                      onSetRenommage({
                        id: bulle.id,
                        kind: "message",
                        text: bulle.text,
                      })
                    }
                    onPartager={() => {
                      void onShare("May", bulle.text);
                    }}
                  />
                )}
              </MessageBubble>
            </div>
          </div>
        );
      })}

      {courant === null ? null : (
        <div className="mb-2 flex items-end justify-start gap-2 message-fade-in">
          <div className="flex size-7 shrink-0 items-end justify-center pb-0.5">
            <MayAvatar
              alt="May"
              mood="recherche"
              state={courant.trim() ? "streaming" : "thinking"}
              variant="message"
            />
          </div>
          <MessageBubble
            className="max-w-[82%] px-3.5 py-2.5 text-sm shadow-xs"
            direction="incoming"
            position="single"
          >
            {courant.trim() ? (
              <MessageResponse className="text-sm leading-relaxed">
                {courant}
              </MessageResponse>
            ) : (
              <div className="flex items-center gap-2 text-[13px] leading-[1.65]">
                <Shimmer
                  as="span"
                  className="whitespace-normal break-words font-medium"
                  duration={1}
                >
                  Réflexion
                </Shimmer>
              </div>
            )}
          </MessageBubble>
        </div>
      )}
      <div ref={basRef} />
    </div>
  );
}
