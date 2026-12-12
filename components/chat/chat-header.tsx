"use client";

import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  BrainIcon,
  Columns2Icon,
  CopyIcon,
  DownloadIcon,
  Edit2Icon,
  GhostIcon,
  MoreHorizontalIcon,
  PanelLeftIcon,
  PinIcon,
  PinOffIcon,
  SearchIcon,
  Share2Icon,
  TrashIcon,
  XIcon,
} from "@mdevs/icons";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { memo, useCallback, useState } from "react";
import { toast } from "sonner";
import useSWR, { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSidebar } from "@/components/ui/sidebar";
import { revalidateChatHistories } from "@/hooks/revalidate-chat-histories";
import { useActiveChat } from "@/hooks/use-active-chat";
import { useChatVisibility } from "@/hooks/use-chat-visibility";
import { confirmInApp, promptInApp } from "@/lib/ui/app-dialog";
import { forceUnlockDOMSchedule } from "@/lib/ui/unlock-dom";
import { cn, fetcher } from "@/lib/utils";
import { EconomyStatusPill } from "../common/economy-status-pill";
import { CompareModelsModal } from "./compare-models-modal";
import { NotificationBell } from "./notification-bell";
import { PublicChatSharePanel } from "./public-share-dialog";
import { getChatHistoryPaginationKey } from "./sidebar-history";
import { VisibilitySelector, type VisibilityType } from "./visibility-selector";

// Le dialogue applicatif est monté globalement, mais si son écouteur n'est pas
// encore en place au premier clic, la promesse ne se résout jamais: on borne
// l'attente et on annule la suppression plutôt que de figer l'interface.
function confirmWithFallback(message: string): Promise<boolean> {
  return Promise.race([
    confirmInApp(message),
    new Promise<boolean>((resolve) => {
      setTimeout(() => resolve(false), 5000);
    }),
  ]);
}

function PureChatHeader({
  chatId,
  selectedVisibilityType,
  isReadonly,
  isSecure,
}: {
  chatId: string;
  selectedVisibilityType: VisibilityType;
  isReadonly: boolean;
  isSecure: boolean;
}) {
  const { state, toggleSidebar, isMobile } = useSidebar();
  const { isGhostMode, toggleGhostMode, resetChat } = useActiveChat();
  const pathname = usePathname();
  const router = useRouter();
  const isHome = pathname === "/";
  const { visibilityType } = useChatVisibility({
    chatId,
    initialVisibilityType: selectedVisibilityType,
    isSecure,
  });
  // Fantôme uniquement sur la page d'accueil (nouvelle conversation)
  const showGhost = isHome;

  const { data: chatData } = useSWR(
    !isHome && chatId ? `/api/chats/${chatId}` : null,
    fetcher
  );
  const { mutate } = useSWRConfig();
  const isArchived = (chatData as any)?.isArchived ?? false;
  const isPinned = (chatData as any)?.pinned ?? false;

  const [_isRenaming, _setIsRenaming] = useState(false);
  const [showPublicShare, setShowPublicShare] = useState(false);
  const [showCompareModels, setShowCompareModels] = useState(false);

  // Préférence « mémoire en mode fantôme » (persistée en base via /api/user/preferences)
  const { data: ghostPrefsData, mutate: mutateGhostPrefs } = useSWR(
    showGhost ? "/api/user/preferences" : null,
    fetcher
  );
  const ghostMemoryEnabled = Boolean(ghostPrefsData?.ghostMemoryEnabled);
  const [isGhostMemSaving, setIsGhostMemSaving] = useState(false);

  const handleToggleGhostMemory = useCallback(
    async (next: boolean) => {
      setIsGhostMemSaving(true);
      try {
        await mutateGhostPrefs(
          { ...ghostPrefsData, ghostMemoryEnabled: next },
          {
            revalidate: false,
            rollbackOnError: true,
          }
        );
        const res = await fetch("/api/user/preferences", {
          body: JSON.stringify({ ghostMemoryEnabled: next }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        });
        if (!res.ok) {
          throw new Error("Erreur de sauvegarde de la préférence");
        }
        await mutateGhostPrefs();
        toast.success(
          next
            ? "Mémoire activée pour les discussions fantômes"
            : "Mémoire désactivée pour les discussions fantômes"
        );
      } catch (e: any) {
        await mutateGhostPrefs();
        toast.error(e.message || "Erreur de sauvegarde de la préférence");
      } finally {
        setIsGhostMemSaving(false);
      }
    },
    [ghostPrefsData, mutateGhostPrefs]
  );

  const handleExport = useCallback(
    async (format: "md" | "json" | "txt" | "html" | "pdf") => {
      try {
        if (format === "html") {
          window.open(
            `/api/chats/${chatId}/export?format=html&inline=true`,
            "_blank",
            "noopener,noreferrer"
          );
          toast.success("Aperçu d'impression / PDF ouvert");
          return;
        }
        const res = await fetch(`/api/chats/${chatId}/export?format=${format}`);
        if (!res.ok) {
          throw new Error("Export échoué");
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `chat-${chatId}.${format}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        toast.success(`Export ${format.toUpperCase()} téléchargé`);
      } catch (e: any) {
        toast.error(e.message || "Erreur export");
      }
    },
    [chatId]
  );

  const handleShareConversation = useCallback(
    async (platform: string) => {
      if (platform === "copy") {
        try {
          const res = await fetch(`/api/chats/${chatId}/share`, {
            credentials: "same-origin",
            method: "POST",
          });
          const json = (await res.json().catch(() => ({}))) as {
            message?: string;
            path?: string;
          };
          if (!res.ok || !json.path) {
            toast.error(
              json.message ||
                "Impossible de créer un lien public lecture seule."
            );
            return;
          }
          const publicUrl = `${window.location.origin}${json.path}`;
          await navigator.clipboard.writeText(publicUrl);
          toast.success(
            "Lien public lecture seule créé et copié (affiché une seule fois)."
          );
          return;
        } catch {
          toast.error("Échec lors de la création du lien public.");
          return;
        }
      }
      if (visibilityType !== "public") {
        toast.error(
          "La conversation doit être publique pour partager. Passez-la en public via le sélecteur de visibilité."
        );
        return;
      }
      const chatUrl = `${window.location.origin}/chat/${chatId}`;
      const text = "Découvrez cette conversation mAI";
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
      if (platform === "native" && navigator.share) {
        navigator
          .share({ text, title: "Partager la conversation mAI", url: chatUrl })
          .catch(() => {});
        return;
      }
      const target = urls[platform];
      if (target) {
        window.open(target, "_blank", "noopener,noreferrer");
      }
    },
    [chatId, visibilityType]
  );

  const handleCopyId = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(chatId);
      toast.success(`ID copié : ${chatId}`);
    } catch {
      toast.error("Impossible de copier l'ID");
    }
  }, [chatId]);

  const handleRename = useCallback(async () => {
    const currentTitle = (chatData as any)?.title ?? "";
    const next = await promptInApp(
      "Nouveau titre de la conversation :",
      currentTitle
    );
    if (next === null) {
      return;
    }
    const trimmed = next.trim();
    if (!trimmed || trimmed === currentTitle) {
      return;
    }
    try {
      const res = await fetch(`/api/chats/${chatId}`, {
        body: JSON.stringify({ title: trimmed }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      if (!res.ok) {
        throw new Error("Erreur");
      }
      toast.success("Conversation renommée");
      // Même paire d'invalidation que l'archivage et l'épinglage, lignes
      // suivantes. Sans elle, le titre restait l'ancien dans la barre latérale
      // — le header et l'historique lisaient deux caches différents.
      mutate(`/api/chats/${chatId}`);
      mutate(unstable_serialize(getChatHistoryPaginationKey));
    } catch {
      toast.error("Erreur lors du renommage");
    }
  }, [chatId, chatData, mutate]);

  const handleToggleArchive = useCallback(async () => {
    try {
      const res = await fetch(`/api/chats/${chatId}`, {
        body: JSON.stringify({ isArchived: !isArchived }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      if (!res.ok) {
        throw new Error();
      }
      toast.success(isArchived ? "Désarchivée" : "Archivée");
      mutate(unstable_serialize(getChatHistoryPaginationKey));
    } catch {
      toast.error("Erreur archivage");
    }
  }, [chatId, isArchived, mutate]);

  const handleTogglePin = useCallback(async () => {
    try {
      const res = await fetch(`/api/chats/${chatId}`, {
        body: JSON.stringify({ pinned: !isPinned }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      if (!res.ok) {
        throw new Error();
      }
      toast.success(isPinned ? "Désépinglée" : "Épinglée");
      mutate(unstable_serialize(getChatHistoryPaginationKey));
    } catch {
      toast.error("Erreur épinglage");
    }
  }, [chatId, isPinned, mutate]);

  const handleDelete = useCallback(async () => {
    // Libération défensive immédiate des pointeurs
    if (typeof document !== "undefined") {
      document.body.style.pointerEvents = "";
    }
    forceUnlockDOMSchedule();

    const confirmed = await confirmWithFallback(
      "Supprimer définitivement cette conversation ?"
    );
    if (!confirmed) {
      forceUnlockDOMSchedule();
      return;
    }

    // Réinitialiser immédiatement l'état du chat actif
    resetChat();

    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/chat?id=${chatId}`,
        { keepalive: true, method: "DELETE" }
      );
      if (!res.ok) {
        throw new Error();
      }
      toast.success("Conversation supprimée");
      router.replace("/");
      await revalidateChatHistories();
    } catch {
      toast.error("Erreur suppression");
      await revalidateChatHistories();
    } finally {
      if (typeof document !== "undefined") {
        document.body.style.pointerEvents = "";
      }
      forceUnlockDOMSchedule();
    }
  }, [chatId, resetChat, router]);

  const isCollapsedDesktop = state === "collapsed" && !isMobile;

  return (
    <header
      className={`sticky top-0 z-10 flex items-center gap-1.5 sm:gap-2 chat-header-glass px-2 sm:px-4 ${isCollapsedDesktop ? "h-[calc(env(safe-area-inset-top)+2.5rem)] pt-[env(safe-area-inset-top)]" : "h-[calc(env(safe-area-inset-top)+3.5rem)] pt-[env(safe-area-inset-top)]"}`}
    >
      {/* Un seul déclencheur : le doublon « bureau replié + mobile » créait
          deux boutons dans l'en-tête. Il reste visible aux deux tailles, avec
          une cible tactile de 44 px sur mobile. */}
      <Button
        aria-label="Afficher ou masquer la barre latérale"
        className="-ml-1 h-11 w-11 min-h-[44px] min-w-[44px] md:h-8 md:min-h-8 md:min-w-8 md:w-8"
        onClick={toggleSidebar}
        size="icon-sm"
        variant="ghost"
      >
        <PanelLeftIcon className="size-5 md:size-4" />
      </Button>

      <Link
        className="flex size-8 items-center justify-center rounded-lg md:hidden overflow-hidden shrink-0"
        href="/"
      >
        <Image
          alt="mAI"
          className="rounded-md"
          height={24}
          src="/logo.png"
          width={24}
        />
      </Link>

      {!isReadonly && (
        <VisibilitySelector
          chatId={chatId}
          isSecure={isSecure}
          selectedVisibilityType={selectedVisibilityType}
        />
      )}

      {/* Options de conversation — à côté du VisibilitySelector (haut à gauche) */}
      {!isHome && !isReadonly && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              aria-label="Options de conversation"
              className="h-10 min-h-[40px] rounded-xl text-xs gap-1.5 px-2.5 border border-border/60 hover:bg-muted md:h-8 md:min-h-0"
              size="sm"
              variant="ghost"
            >
              <MoreHorizontalIcon className="size-4" />
              <span className="hidden sm:inline">Options</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuItem
              onClick={() =>
                window.dispatchEvent(
                  new CustomEvent("open-conversation-search")
                )
              }
            >
              <SearchIcon className="size-4" />
              <span>Rechercher dans la conversation</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleRename}>
              <Edit2Icon className="size-4" />
              <span>Renommer</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={handleCopyId}>
              <CopyIcon className="size-4" />
              <span>Copier l'ID</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                const url = `${window.location.origin}/chat/${chatId}`;
                navigator.clipboard
                  .writeText(url)
                  .then(() => toast.success("Lien copié"));
              }}
            >
              <CopyIcon className="size-4" />
              <span>Copier le lien</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleTogglePin}>
              {isPinned ? (
                <PinOffIcon className="size-4" />
              ) : (
                <PinIcon className="size-4" />
              )}
              <span>{isPinned ? "Désépingler" : "Épingler"}</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={handleToggleArchive}>
              {isArchived ? (
                <ArchiveRestoreIcon className="size-4" />
              ) : (
                <ArchiveIcon className="size-4" />
              )}
              <span>{isArchived ? "Désarchiver" : "Archiver"}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="text-xs">
                <DownloadIcon className="size-3.5" />
                <span>Exporter</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuItem onClick={() => handleExport("pdf")}>
                  PDF (.pdf)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleExport("html")}>
                  Aperçu imprimable (.html)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleExport("md")}>
                  Markdown (.md)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleExport("json")}>
                  JSON (.json)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleExport("txt")}>
                  Texte (.txt)
                </DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onClick={(e) => {
                e.preventDefault();
                handleDelete();
              }}
            >
              <TrashIcon className="size-4" />
              <span>Supprimer</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {showGhost && (
        <div className="relative group/ghost flex items-center">
          <Button
            aria-label={
              isGhostMode
                ? "Désactiver le Mode fantôme"
                : "Activer le Mode fantôme"
            }
            className={cn(
              "h-8 rounded-xl text-xs gap-1.5 px-2.5 transition-all border cursor-pointer",
              isGhostMode
                ? "bg-ghost/15 border-ghost/40 text-ghost font-medium shadow-xs ring-1 ring-ghost/30 hover:bg-ghost/25"
                : "border-border/60 hover:bg-muted text-muted-foreground hover:text-foreground"
            )}
            onClick={toggleGhostMode}
            size="sm"
            variant="ghost"
          >
            <GhostIcon
              className={cn(
                "size-3.5 shrink-0",
                isGhostMode
                  ? "text-ghost animate-pulse"
                  : "text-muted-foreground"
              )}
            />
            <span>{isGhostMode ? "Fantôme actif" : "Fantôme"}</span>
          </Button>
          {/* Panneau options au survol : personnalisation mémoire */}
          <div
            className="absolute left-0 top-full z-50 mt-2 w-72 rounded-2xl border border-border/70 bg-popover p-3.5 text-popover-foreground shadow-2xl ring-1 ring-foreground/5 opacity-0 invisible translate-y-1 pointer-events-none transition-all duration-150 group-hover/ghost:opacity-100 group-hover/ghost:visible group-hover/ghost:translate-y-0 group-hover/ghost:pointer-events-auto group-focus-within/ghost:opacity-100 group-focus-within/ghost:visible group-focus-within/ghost:pointer-events-auto"
            onMouseDown={(e) => e.preventDefault()}
          >
            <div className="flex items-center gap-2 mb-2">
              <GhostIcon className="size-3.5 shrink-0 text-ghost" />
              <span className="text-xs font-semibold">Mode fantôme</span>
              <span className="text-[10px] text-muted-foreground ml-auto">
                Discussion éphémère
              </span>
            </div>
            <label
              className={cn(
                "flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors",
                ghostMemoryEnabled
                  ? "border-info/50 bg-info/10"
                  : "border-border/50 hover:bg-muted/40"
              )}
            >
              <input
                checked={ghostMemoryEnabled}
                className="mt-0.5 size-3.5 accent-info cursor-pointer"
                disabled={isGhostMemSaving}
                onChange={(e) => handleToggleGhostMemory(e.target.checked)}
                type="checkbox"
              />
              <span className="flex flex-col gap-0.5">
                <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <BrainIcon className="size-3.5 text-info" />
                  Personnaliser avec la mémoire
                </span>
                <span className="text-[11px] text-muted-foreground leading-snug">
                  L'IA pourra utiliser votre mémoire personnalisée dans les
                  discussions fantômes (la discussion elle-même reste non
                  enregistrée). Choix mémorisé pour vos prochaines sessions.
                </span>
              </span>
            </label>
          </div>
        </div>
      )}

      <div className="ml-auto flex items-center gap-2">
        {!isReadonly && !isGhostMode ? (
          <Button
            aria-label="Comparer deux modèles"
            className="rounded-xl text-xs gap-1.5 h-8 border-border/60 hover:bg-muted"
            onClick={() => setShowCompareModels(true)}
            size="sm"
            variant="outline"
          >
            <Columns2Icon className="size-3.5" />
            <span className="hidden md:inline">Comparer</span>
          </Button>
        ) : null}
        {!isHome && !isReadonly ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                aria-label="Partager"
                className="rounded-xl text-xs gap-1.5 h-8 border-border/60 hover:bg-muted"
                size="sm"
                variant="outline"
              >
                <Share2Icon className="size-3.5" />
                <span className="hidden sm:inline">Partager</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onClick={() => setShowPublicShare(true)}>
                Lien public lecture seule…
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => handleShareConversation("copy")}>
                Copier le lien
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleShareConversation("x")}>
                Partager sur X
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => handleShareConversation("facebook")}
              >
                Partager sur Facebook
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => handleShareConversation("linkedin")}
              >
                Partager sur LinkedIn
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => handleShareConversation("whatsapp")}
              >
                Partager sur WhatsApp
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => handleShareConversation("telegram")}
              >
                Partager sur Telegram
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => handleShareConversation("native")}
              >
                Partager…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        <EconomyStatusPill compact />
        <NotificationBell />
      </div>
      {showPublicShare && !isHome && (
        <div
          aria-label="Partage public lecture seule"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4"
          role="dialog"
        >
          <div className="surface-card w-full max-w-md flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">
                Lien public lecture seule
              </h2>
              <button
                aria-label="Fermer"
                className="rounded-lg p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                onClick={() => setShowPublicShare(false)}
                type="button"
              >
                <XIcon className="size-4" />
              </button>
            </div>
            <PublicChatSharePanel chatId={chatId} />
          </div>
        </div>
      )}
      {showCompareModels && (
        <CompareModelsModal
          chatId={chatId}
          onClose={() => setShowCompareModels(false)}
        />
      )}
    </header>
  );
}

export const ChatHeader = memo(
  PureChatHeader,
  (prevProps, nextProps) =>
    prevProps.chatId === nextProps.chatId &&
    prevProps.selectedVisibilityType === nextProps.selectedVisibilityType &&
    prevProps.isReadonly === nextProps.isReadonly &&
    prevProps.isSecure === nextProps.isSecure
);
