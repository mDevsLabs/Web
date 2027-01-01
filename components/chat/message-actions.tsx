import type { UseChatHelpers } from "@ai-sdk/react";
import {
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  GitForkIcon,
  LanguagesIcon,
  MoreHorizontalIcon,
  PencilIcon,
  Share2Icon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  Volume2Icon,
  VolumeXIcon,
} from "@mdevs/icons";
import equal from "fast-deep-equal";
import { usePathname, useRouter } from "next/navigation";
import { memo, useCallback, useState } from "react";
import { toast } from "sonner";
import useSWR, { useSWRConfig } from "swr";
import { useCopyToClipboard } from "usehooks-ts";
import { RetryDropdown } from "@/components/common/retry-dropdown";
import { useActiveChat } from "@/hooks/use-active-chat";
import { speakText, stopSpeaking } from "@/hooks/use-speech";
import { extractApiErrorMessage } from "@/lib/api/client-error";
import { useIsInFlightChat } from "@/lib/chat/in-flight";
import type { Vote } from "@/lib/db/schema";
import {
  TRANSLATION_TARGETS,
  translationTargetLabel,
} from "@/lib/i18n/languages";
import type { ChatMessage } from "@/lib/types";
import { fetcher } from "@/lib/utils";
import {
  MessageAction as Action,
  MessageActions as Actions,
} from "../ai-elements/message";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import {
  MessageTranslationBlock,
  useMessageTranslation,
} from "./message-translation";

export function PureMessageActions({
  allMessages,
  chatId,
  message,
  vote,
  isLoading,
  onEdit,
  onRegenerateTruncated,
  onSetMessages,
}: {
  allMessages?: ChatMessage[];
  chatId: string;
  message: ChatMessage;
  vote: Vote | undefined;
  isLoading: boolean;
  onEdit?: () => void;
  onRegenerateTruncated?: (params: {
    removedMessages: ChatMessage[];
    targetMessageId: string;
    variant?: "default" | "shorter" | "longer";
  }) => void;
  onSetMessages?: UseChatHelpers<ChatMessage>["setMessages"];
}) {
  const { mutate } = useSWRConfig();
  const pathname = usePathname();
  const router = useRouter();
  const isHome = pathname === "/";
  const isInFlight = useIsInFlightChat(chatId);
  const [_, copyToClipboard] = useCopyToClipboard();
  const activeChat = useActiveChat();
  const messages = allMessages ?? activeChat.messages;
  const regenerateTruncated =
    onRegenerateTruncated ?? activeChat.regenerateTruncated;
  const setMessages = onSetMessages ?? activeChat.setMessages;

  const textFromParts = message.parts
    ?.filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n")
    .trim();

  // prefs for regenerate mode
  const { data: notifPrefs } = useSWR(
    "/api/notifications/preferences",
    fetcher,
    { dedupingInterval: 30_000 }
  );
  const regenerateMode: "truncate" | "fork" =
    notifPrefs?.regenerateMode === "fork" ? "fork" : "truncate";

  // Ne jamais interroger `/api/chats/[id]` depuis la page d'accueil `/` ou
  // pendant l'envoi initial où l'UUID client n'est pas encore persisté en base.
  const { data: chatData } = useSWR(
    !isHome && !isInFlight && chatId ? `/api/chats/${chatId}` : null,
    fetcher,
    {
      dedupingInterval: 10_000,
      shouldRetryOnError: false,
    }
  );
  const visibility = (chatData as any)?.visibility ?? "private";

  // Traduction : l'état est local au message, donc le bloc disparaît avec lui.
  const {
    defaultTarget,
    state: translation,
    translate,
  } = useMessageTranslation(textFromParts);

  const handleCopy = useCallback(async () => {
    if (!textFromParts) {
      toast.error("Aucun texte à copier !");
      return;
    }

    await copyToClipboard(textFromParts);
    toast.success("Copié dans le presse-papiers !");
  }, [copyToClipboard, textFromParts]);

  const handleUpvote = useCallback(() => {
    const upvote = fetch(
      `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/vote`,
      {
        body: JSON.stringify({
          chatId,
          messageId: message.id,
          type: "up",
        }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      }
    );

    toast.promise(upvote, {
      error: "Échec de l'enregistrement du vote.",
      loading: "Envoi du vote...",
      success: () => {
        mutate<Vote[]>(
          `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/vote?chatId=${chatId}`,
          (currentVotes) => {
            if (!currentVotes) {
              return [];
            }

            const votesWithoutCurrent = currentVotes.filter(
              (currentVote) => currentVote.messageId !== message.id
            );

            return [
              ...votesWithoutCurrent,
              {
                chatId,
                isUpvoted: true,
                messageId: message.id,
              },
            ];
          },
          { revalidate: false }
        );

        return "Réponse appréciée !";
      },
    });
  }, [chatId, message.id, mutate]);

  const handleFork = useCallback(async () => {
    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/chats/${chatId}/fork`,
        {
          body: JSON.stringify({ upToMessageId: message.id }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(extractApiErrorMessage(data) || "Erreur fork");
      }
      toast.success("Branche créée");
      router.push(`/chat/${data.id}`);
    } catch (e: any) {
      toast.error(e.message || "Impossible de brancher");
    }
  }, [chatId, message.id, router]);

  const [isSpeaking, setIsSpeaking] = useState(false);
  const handleSpeak = useCallback(() => {
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }
    if (!textFromParts) {
      toast.error("Aucun texte à lire");
      return;
    }
    setIsSpeaking(true);
    speakText(textFromParts);
    // reset after utterance ends (approx)
    setTimeout(
      () => setIsSpeaking(false),
      Math.min(30_000, textFromParts.length * 60)
    );
  }, [isSpeaking, textFromParts]);

  const handleDownvote = useCallback(() => {
    const downvote = fetch(
      `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/vote`,
      {
        body: JSON.stringify({
          chatId,
          messageId: message.id,
          type: "down",
        }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      }
    );

    toast.promise(downvote, {
      error: "Échec de l'enregistrement du vote.",
      loading: "Envoi du vote...",
      success: () => {
        mutate<Vote[]>(
          `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/vote?chatId=${chatId}`,
          (currentVotes) => {
            if (!currentVotes) {
              return [];
            }

            const votesWithoutCurrent = currentVotes.filter(
              (currentVote) => currentVote.messageId !== message.id
            );

            return [
              ...votesWithoutCurrent,
              {
                chatId,
                isUpvoted: false,
                messageId: message.id,
              },
            ];
          },
          { revalidate: false }
        );

        return "Vote enregistré !";
      },
    });
  }, [chatId, message.id, mutate]);

  const handleRegenerate = useCallback(
    async (variant: "default" | "shorter" | "longer" = "default") => {
      try {
        // Determine target user message id
        let targetUserId: string | null = null;
        let targetIndex = -1;
        if (message.role === "user") {
          targetUserId = message.id;
          targetIndex = messages.findIndex(
            (m: ChatMessage) => m.id === message.id
          );
        } else {
          // assistant: find preceding user (ou dernier message user si bulle éphémère)
          const idx = messages.findIndex(
            (m: ChatMessage) => m.id === message.id
          );
          const startIdx = idx >= 0 ? idx - 1 : messages.length - 1;
          for (let i = startIdx; i >= 0; i--) {
            if (messages[i].role === "user") {
              targetUserId = messages[i].id;
              targetIndex = i;
              break;
            }
          }
          if (!targetUserId) {
            toast.error("Aucun message utilisateur précédent à régénérer");
            return;
          }
        }

        if (regenerateMode === "fork") {
          // Fork branch up to target user message
          const res = await fetch(`/api/chats/${chatId}/fork`, {
            body: JSON.stringify({ upToMessageId: targetUserId }),
            headers: { "Content-Type": "application/json" },
            method: "POST",
          });
          const data = await res.json();
          if (!res.ok) {
            throw new Error(extractApiErrorMessage(data) || "Erreur fork");
          }
          toast.success(
            "Branche créée — régénération dans la nouvelle conversation"
          );
          router.push(`/chat/${data.id}`);
          return;
        }

        // truncate mode : le remplacement de la queue est DIFFÉRÉ — le serveur ne
        // supprime les anciens messages qu'après le succès de la nouvelle
        // réponse, et l'écran est restauré si la génération échoue (issue #46).
        // Supprimer en base avant de générer détruisait le tour valide à chaque
        // échec de /api/chat.
        if (targetUserId) {
          const removedMessages =
            targetIndex >= 0 ? messages.slice(targetIndex + 1) : [];
          if (targetIndex >= 0) {
            setMessages((prev: ChatMessage[]) =>
              prev.slice(0, targetIndex + 1)
            );
          }
          regenerateTruncated({
            removedMessages,
            targetMessageId: targetUserId,
            variant,
          });
          toast.success(
            variant === "shorter"
              ? "Régénération plus courte lancée"
              : variant === "longer"
                ? "Régénération plus détaillée lancée"
                : "Régénération lancée"
          );
        }
      } catch (e: any) {
        toast.error(e.message || "Erreur régénération");
      }
    },
    [
      chatId,
      message,
      messages,
      regenerateMode,
      regenerateTruncated,
      router,
      setMessages,
    ]
  );

  const handleShare = useCallback(
    (platform: string) => {
      if (visibility !== "public") {
        toast.error(
          "La conversation doit être publique pour partager. Passez-la en public via le sélecteur de visibilité."
        );
        return;
      }
      const chatUrl = `${window.location.origin}/chat/${chatId}#${message.id}`;
      const text = textFromParts
        ? `${textFromParts.slice(0, 280)} — via mAI`
        : "Découvrez cette conversation mAI";
      const encodedText = encodeURIComponent(text);
      const encodedUrl = encodeURIComponent(chatUrl);
      const urls: Record<string, string> = {
        copy: chatUrl,
        facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
        linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
        telegram: `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`,
        whatsapp: `https://wa.me/?text=${encodedText}%20${encodedUrl}`,
        x: `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`,
      };
      if (platform === "copy") {
        navigator.clipboard
          .writeText(`${text}\n${chatUrl}`)
          .then(() => toast.success("Lien copié !"))
          .catch(() => toast.error("Échec copie"));
        return;
      }
      if (platform === "native" && (navigator as any).share) {
        (navigator as any)
          .share({ text, title: "Partager message mAI", url: chatUrl })
          .catch(() => {});
        return;
      }
      const url = urls[platform];
      if (url) {
        window.open(url, "_blank", "noopener,noreferrer");
      }
    },
    [chatId, message.id, textFromParts, visibility]
  );

  if (isLoading) {
    return null;
  }

  if (message.role === "user") {
    return (
      <Actions className="-mr-0.5 justify-end opacity-100 md:opacity-0 md:transition-opacity md:duration-150 md:group-hover/message:opacity-100 focus-within:opacity-100">
        <div className="flex items-center gap-0.5">
          <Action
            className="size-7 text-muted-foreground/75 hover:text-foreground"
            onClick={handleCopy}
            tooltip="Copier"
          >
            <CopyIcon className="size-4" />
          </Action>
          {onEdit ? (
            <Action
              className="size-7 text-muted-foreground/75 hover:text-foreground"
              data-testid="message-edit-button"
              onClick={onEdit}
              tooltip="Modifier"
            >
              <PencilIcon className="size-4" />
            </Action>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                aria-label="Plus d'actions"
                className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground/75 hover:bg-muted/40 hover:text-foreground"
                type="button"
              >
                <MoreHorizontalIcon className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <RetryDropdown
                asSubmenu
                label="Réessayer"
                onSelect={(variant) => void handleRegenerate(variant)}
              />
              <DropdownMenuSeparator />
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Share2Icon className="size-4" />
                  <span>Partager</span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-48">
                  <DropdownMenuItem onClick={() => handleShare("copy")}>
                    Copier le texte + lien
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleShare("x")}>
                    Partager sur X
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleShare("facebook")}>
                    Facebook
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleShare("linkedin")}>
                    LinkedIn
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleShare("whatsapp")}>
                    WhatsApp
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleShare("telegram")}>
                    Telegram
                  </DropdownMenuItem>
                  {typeof navigator !== "undefined" &&
                    Boolean((navigator as { share?: unknown }).share) && (
                      <DropdownMenuItem onClick={() => handleShare("native")}>
                        Partage natif
                      </DropdownMenuItem>
                    )}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </Actions>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <Actions className="-ml-0.5 opacity-100 md:opacity-0 md:transition-opacity md:duration-150 md:group-hover/message:opacity-100 focus-within:opacity-100">
        <Action
          className="size-7 text-muted-foreground/75 hover:text-foreground"
          onClick={handleCopy}
          tooltip="Copier"
        >
          <CopyIcon className="size-4" />
        </Action>

        <RetryDropdown
          align="start"
          label="Réessayer"
          onSelect={(variant) => void handleRegenerate(variant)}
          variant="icon"
        />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              aria-label="Donner son avis"
              className={`inline-flex h-7 items-center gap-0.5 rounded-md px-1.5 text-xs hover:bg-muted/40 ${
                vote?.isUpvoted
                  ? "text-success"
                  : vote && !vote.isUpvoted
                    ? "text-destructive"
                    : "text-muted-foreground/75 hover:text-foreground"
              }`}
              title="Avis"
              type="button"
            >
              {vote && !vote.isUpvoted ? (
                <ThumbsDownIcon className="size-3.5" />
              ) : (
                <ThumbsUpIcon className="size-3.5" />
              )}
              <ChevronDownIcon className="size-3 opacity-70" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-48">
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
              Évaluer cette réponse
            </DropdownMenuLabel>
            <DropdownMenuItem
              data-testid="message-upvote"
              disabled={vote?.isUpvoted}
              onClick={handleUpvote}
            >
              <ThumbsUpIcon className="size-4 text-success" />
              <span>Bonne réponse</span>
              {vote?.isUpvoted ? (
                <CheckIcon className="ml-auto size-3.5 text-success" />
              ) : null}
            </DropdownMenuItem>
            <DropdownMenuItem
              data-testid="message-downvote"
              disabled={Boolean(vote && !vote.isUpvoted)}
              onClick={handleDownvote}
            >
              <ThumbsDownIcon className="size-4 text-destructive" />
              <span>Mauvaise réponse</span>
              {vote && !vote.isUpvoted ? (
                <CheckIcon className="ml-auto size-3.5 text-destructive" />
              ) : null}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              aria-label="Plus d'actions"
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground/75 hover:bg-muted/40 hover:text-foreground"
              title="Plus d'actions"
              type="button"
            >
              <MoreHorizontalIcon className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-52">
            <DropdownMenuItem onClick={handleSpeak}>
              {isSpeaking ? (
                <>
                  <VolumeXIcon className="size-4" />
                  <span>Arrêter la lecture</span>
                </>
              ) : (
                <>
                  <Volume2Icon className="size-4" />
                  <span>Écouter la réponse</span>
                </>
              )}
            </DropdownMenuItem>

            <DropdownMenuSub>
              <DropdownMenuSubTrigger disabled={translation.isPending}>
                <LanguagesIcon className="size-4" />
                <span>
                  {translation.isPending ? "Traduction…" : "Traduire"}
                </span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-72 w-48 overflow-y-auto">
                {defaultTarget ? (
                  <>
                    <DropdownMenuItem onClick={() => translate(defaultTarget)}>
                      {translationTargetLabel(defaultTarget)} (préf.)
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                ) : null}
                {TRANSLATION_TARGETS.map((target) => (
                  <DropdownMenuItem
                    key={target.code}
                    onClick={() => translate(target.code)}
                  >
                    <span>{target.label}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Share2Icon className="size-4" />
                <span>Partager</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-48">
                <DropdownMenuItem onClick={() => handleShare("copy")}>
                  Copier le texte + lien
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleShare("x")}>
                  Partager sur X
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleShare("facebook")}>
                  Facebook
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleShare("linkedin")}>
                  LinkedIn
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleShare("whatsapp")}>
                  WhatsApp
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleShare("telegram")}>
                  Telegram
                </DropdownMenuItem>
                {typeof navigator !== "undefined" &&
                  Boolean((navigator as { share?: unknown }).share) && (
                    <DropdownMenuItem onClick={() => handleShare("native")}>
                      Partage natif
                    </DropdownMenuItem>
                  )}
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            <DropdownMenuSeparator />

            <DropdownMenuItem onClick={handleFork}>
              <GitForkIcon className="size-4" />
              <span>Brancher (fork)</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </Actions>
      {/* Le bloc vit HORS de <Actions> : celle-ci s'efface au survol, une
          traduction affichée doit rester lisible. */}
      <MessageTranslationBlock state={translation} />
    </div>
  );
}

export const MessageActions = memo(
  PureMessageActions,
  (prevProps, nextProps) => {
    if (!equal(prevProps.vote, nextProps.vote)) {
      return false;
    }
    if (prevProps.isLoading !== nextProps.isLoading) {
      return false;
    }
    if (prevProps.message.id !== nextProps.message.id) {
      return false;
    }
    if (prevProps.chatId !== nextProps.chatId) {
      return false;
    }
    if (prevProps.allMessages?.length !== nextProps.allMessages?.length) {
      return false;
    }
    if (prevProps.onRegenerateTruncated !== nextProps.onRegenerateTruncated) {
      return false;
    }
    if (prevProps.onSetMessages !== nextProps.onSetMessages) {
      return false;
    }

    return true;
  }
);
