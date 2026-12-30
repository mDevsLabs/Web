"use client";

import { MessageSquareIcon, PinIcon, PlusIcon } from "@mdevs/icons";
import { Button, Input } from "@mdevs/ui/primitives";
import {
  type ConversationListe,
  type Fil,
  MenuActions,
} from "@/components/quizzly/coach-parts";
import { COACH_CONVERSATIONS_URL } from "@/lib/quizzly/coach-paths";
import {
  markdownConversation,
  nomFichierCoach,
  telechargerMarkdown,
} from "@/lib/quizzly/coach-share";
import { playClickSound } from "@/lib/quizzly/sound-effects";
import { cn, fetcher } from "@/lib/utils";

/**
 * Volet latéral d'historique des conversations du coach Quizzly.
 */
export function CoachHistorySidebar({
  conversationId,
  conversations,
  historiqueOuvert,
  onNewConversation,
  onPatchConversation,
  onSelectConversation,
  onSetMessage,
  onSetRenommage,
  onShare,
  renommage,
}: {
  conversationId: string | null;
  conversations: ConversationListe[];
  historiqueOuvert: boolean;
  onNewConversation: () => void;
  onPatchConversation: (
    id: string,
    corps: { pinned?: boolean; title?: string }
  ) => Promise<void>;
  onSelectConversation: (id: string) => void;
  onSetMessage: (msg: string | null) => void;
  onSetRenommage: (
    value: { id: string; kind: "conversation" | "message"; text: string } | null
  ) => void;
  onShare: (titre: string, texte: string) => Promise<void>;
  renommage: {
    id: string;
    kind: "conversation" | "message";
    text: string;
  } | null;
}) {
  return (
    <aside
      className={cn(
        "flex max-h-72 shrink-0 flex-col gap-3 overflow-auto border-b border-border bg-card p-4 md:max-h-none md:w-72 md:border-r md:border-b-0",
        historiqueOuvert ? "flex" : "hidden md:flex"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-medium text-foreground">Historique</h2>
        <Button
          className="rounded-xl bg-q-level px-3 text-xs font-medium text-q-on hover:opacity-90"
          onClick={() => {
            playClickSound();
            onNewConversation();
          }}
          size="sm"
          type="button"
          variant="solid"
        >
          <PlusIcon className="size-3.5" />
          Nouveau
        </Button>
      </div>

      {conversations.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground">
          Les conversations apparaîtront ici.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {conversations.map((conversation) => {
            const actif = conversation.id === conversationId;
            const edition =
              renommage?.kind === "conversation" &&
              renommage.id === conversation.id;
            return (
              <li
                className={cn(
                  "group flex items-center gap-2 rounded-2xl border px-3 py-2 text-sm transition-all",
                  actif
                    ? "border-q-level/60 bg-q-level/10 font-semibold text-foreground shadow-xs"
                    : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                )}
                key={conversation.id}
              >
                <MessageSquareIcon
                  className={cn(
                    "size-4 shrink-0",
                    actif ? "text-q-level" : "text-muted-foreground"
                  )}
                />
                {edition ? (
                  <form
                    className="flex min-w-0 flex-1 flex-col gap-1"
                    onSubmit={(evenement) => {
                      evenement.preventDefault();
                      void onPatchConversation(conversation.id, {
                        title: renommage.text,
                      });
                    }}
                  >
                    <Input
                      className="h-8 bg-background text-xs text-foreground"
                      maxLength={80}
                      onChange={(evenement) =>
                        onSetRenommage({
                          id: conversation.id,
                          kind: "conversation",
                          text: evenement.target.value,
                        })
                      }
                      value={renommage.text}
                    />
                    <Button
                      className="h-7 rounded-lg bg-q-level px-2 text-xs font-medium text-q-on"
                      size="sm"
                      type="submit"
                      variant="solid"
                    >
                      Enregistrer
                    </Button>
                  </form>
                ) : (
                  <button
                    className="min-w-0 flex-1 truncate text-left text-xs"
                    onClick={() => {
                      playClickSound();
                      onSelectConversation(conversation.id);
                    }}
                    type="button"
                  >
                    {conversation.pinned ? (
                      <PinIcon className="mr-1 inline size-3 text-warning" />
                    ) : null}
                    {conversation.title}
                  </button>
                )}
                <MenuActions
                  epingle={conversation.pinned}
                  onEpingler={() => {
                    void onPatchConversation(conversation.id, {
                      pinned: !conversation.pinned,
                    });
                  }}
                  onExporter={() => {
                    void (async () => {
                      const charge = (await fetcher(
                        `${COACH_CONVERSATIONS_URL}/${conversation.id}`
                      )) as Fil;
                      telechargerMarkdown(
                        nomFichierCoach(charge.conversation.title),
                        markdownConversation(
                          charge.conversation.title,
                          charge.messages
                        )
                      );
                    })().catch(() => {
                      onSetMessage("L'export a échoué.");
                    });
                  }}
                  onPartager={() => {
                    void (async () => {
                      const charge = (await fetcher(
                        `${COACH_CONVERSATIONS_URL}/${conversation.id}`
                      )) as Fil;
                      await onShare(
                        charge.conversation.title,
                        markdownConversation(
                          charge.conversation.title,
                          charge.messages
                        )
                      );
                    })();
                  }}
                  onRenommer={() =>
                    onSetRenommage({
                      id: conversation.id,
                      kind: "conversation",
                      text: conversation.title,
                    })
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
