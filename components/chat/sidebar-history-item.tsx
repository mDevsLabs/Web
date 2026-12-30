import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CheckIcon,
  Edit2Icon,
  FolderIcon,
  PinIcon,
  PinOffIcon,
  XIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { memo, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import useSWR, { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { useChatVisibility } from "@/hooks/use-chat-visibility";
import { getChatHistoryPaginationKey } from "@/lib/chat/history-pagination";
import type { Chat } from "@/lib/db/schema";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import {
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
} from "../ui/sidebar";
import { ChatAgentIcon } from "./chat-agent-icon";
import {
  CheckCircleFillIcon,
  GlobeIcon,
  LockIcon,
  MoreHorizontalIcon,
  ShareIcon,
  TrashIcon,
} from "./icons";
import { ProjectIcon } from "./project-icon";

const PureChatItem = ({
  chat,
  isActive,
  onDelete,
  onManageSecurity,
  setOpenMobile,
  projects,
}: {
  chat: Chat & {
    agentIcon?: string | null;
    agentColor?: string | null;
    agentName?: string | null;
    isSecure?: boolean;
  };
  isActive: boolean;
  onDelete: (chatId: string) => void;
  onManageSecurity: (chat: Chat) => void;
  setOpenMobile: (open: boolean) => void;
  projects?: { id: string; name: string; icon: string }[];
}) => {
  const { visibilityType, setVisibilityType } = useChatVisibility({
    chatId: chat.id,
    initialVisibilityType: chat.visibility,
    isSecure: Boolean(chat.isSecure),
  });
  const closeMobile = useCallback(() => {
    setOpenMobile(false);
  }, [setOpenMobile]);

  const [isEditing, setIsEditing] = useState(false);
  const [titleValue, setTitleValue] = useState(chat.title);

  useEffect(() => {
    setTitleValue(chat.title);
  }, [chat.title]);

  const handleSetPrivate = useCallback(() => {
    setVisibilityType("private");
  }, [setVisibilityType]);

  const handleSetPublic = useCallback(() => {
    setVisibilityType("public");
  }, [setVisibilityType]);

  const { mutate } = useSWRConfig();
  const { data: userPref } = useSWR<{ showAgentChatIcons?: boolean }>(
    "/api/user/preferences",
    (url: string) => fetch(url).then((r) => r.json()),
    { dedupingInterval: 60_000 }
  );
  const showIcon = userPref?.showAgentChatIcons ?? true;
  const handleDelete = useCallback(() => {
    onDelete(chat.id);
  }, [chat.id, onDelete]);

  const handleRename = useCallback(async () => {
    const trimmed = titleValue.trim();
    if (!trimmed || trimmed === chat.title) {
      setIsEditing(false);
      setTitleValue(chat.title);
      return;
    }
    const res = await fetch(`/api/chats/${chat.id}`, {
      body: JSON.stringify({ title: trimmed }),
      headers: { "Content-Type": "application/json" },
      method: "PATCH",
    });
    if (res.ok) {
      toast.success("Discussion renommée");
      setIsEditing(false);
      mutate(unstable_serialize(getChatHistoryPaginationKey));
      mutate(`/api/chats/${chat.id}`);
    } else {
      toast.error("Erreur lors du renommage");
    }
  }, [chat.id, chat.title, titleValue, mutate]);

  const handleMoveToProject = useCallback(
    async (projectId: string | null) => {
      const res = await fetch(`/api/chats/${chat.id}`, {
        body: JSON.stringify({ projectId }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      if (res.ok) {
        toast.success(projectId ? "Déplacé" : "Retiré du dossier");
        mutate(unstable_serialize(getChatHistoryPaginationKey));
        mutate("/api/projects");
      } else {
        toast.error("Erreur déplacement");
      }
    },
    [chat.id, mutate]
  );

  const handleTogglePin = useCallback(async () => {
    const res = await fetch(`/api/chats/${chat.id}`, {
      body: JSON.stringify({ pinned: !(chat as any).pinned }),
      headers: { "Content-Type": "application/json" },
      method: "PATCH",
    });
    if (res.ok) {
      toast.success((chat as any).pinned ? "Désépinglé" : "Épinglé");
      mutate(unstable_serialize(getChatHistoryPaginationKey));
    }
  }, [chat, mutate]);

  const handleToggleArchive = useCallback(async () => {
    const res = await fetch(`/api/chats/${chat.id}`, {
      body: JSON.stringify({ isArchived: !(chat as any).isArchived }),
      headers: { "Content-Type": "application/json" },
      method: "PATCH",
    });
    if (res.ok) {
      toast.success((chat as any).isArchived ? "Désarchivé" : "Archivé");
      mutate(unstable_serialize(getChatHistoryPaginationKey));
    }
  }, [chat, mutate]);

  if (isEditing) {
    return (
      <SidebarMenuItem className="px-1 py-0.5">
        <div className="flex items-center gap-1 w-full bg-sidebar-accent/50 rounded-md p-1 border border-border/60">
          <input
            autoFocus
            className="h-6 w-full rounded bg-background px-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            maxLength={100}
            onChange={(e) => setTitleValue(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleRename();
              } else if (e.key === "Escape") {
                setIsEditing(false);
                setTitleValue(chat.title);
              }
            }}
            value={titleValue}
          />
          <button
            className="rounded p-1 text-success hover:bg-background/80"
            onClick={handleRename}
            title="Enregistrer"
            type="button"
          >
            <CheckIcon className="size-3.5" />
          </button>
          <button
            className="p-1 text-muted-foreground hover:bg-background/80 rounded"
            onClick={() => {
              setIsEditing(false);
              setTitleValue(chat.title);
            }}
            title="Annuler"
            type="button"
          >
            <XIcon className="size-3.5" />
          </button>
        </div>
      </SidebarMenuItem>
    );
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        className="h-8 rounded-none text-[13px] text-sidebar-foreground/50 transition-all duration-150 hover:bg-transparent hover:text-sidebar-foreground data-active:bg-transparent data-active:font-normal data-active:text-sidebar-foreground/50 data-[active=true]:text-sidebar-foreground data-[active=true]:font-medium data-[active=true]:border-b data-[active=true]:border-dashed data-[active=true]:border-sidebar-foreground/50"
        isActive={isActive}
      >
        <Link
          className="flex items-center gap-2 overflow-hidden w-full"
          href={`/chat/${chat.id}`}
          onClick={closeMobile}
        >
          {showIcon && (
            <ChatAgentIcon
              agentColor={chat.agentColor}
              agentIcon={chat.agentIcon}
              size={14}
            />
          )}
          {chat.isSecure ? (
            <span
              aria-label="Conversation sécurisée"
              className="shrink-0 text-sidebar-foreground/50"
              title="Conversation sécurisée"
            >
              <LockIcon size={12} />
            </span>
          ) : null}
          <span className="truncate">{chat.title}</span>
        </Link>
      </SidebarMenuButton>

      {/* Un dropdown modal pose pointer-events: none sur <body> pendant que
          l'AlertDialog de suppression s'ouvre: le filet de sidebar-history ne
          suffit pas toujours à le relâcher, et l'interface reste inerte. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <SidebarMenuAction
            className="mr-0.5 rounded-md text-sidebar-foreground/50 ring-0 transition-colors duration-150 focus-visible:ring-0 hover:text-sidebar-foreground data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            showOnHover={false}
          >
            <MoreHorizontalIcon />
            <span className="sr-only">Plus d'options</span>
          </SidebarMenuAction>
        </DropdownMenuTrigger>

        <DropdownMenuContent align="end" side="bottom">
          <DropdownMenuItem
            className="cursor-pointer"
            onClick={() => {
              setTitleValue(chat.title);
              setIsEditing(true);
            }}
          >
            <Edit2Icon className="size-4" />
            <span>Renommer</span>
          </DropdownMenuItem>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="cursor-pointer">
              <ShareIcon />
              <span>Partager</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent>
                <DropdownMenuItem
                  className="cursor-pointer flex-row justify-between"
                  onClick={handleSetPrivate}
                >
                  <div className="flex flex-row items-center gap-2">
                    <LockIcon size={12} />
                    <span>Privé</span>
                  </div>
                  {visibilityType === "private" ? (
                    <CheckCircleFillIcon />
                  ) : null}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="cursor-pointer flex-row justify-between"
                  onClick={handleSetPublic}
                >
                  <div className="flex flex-row items-center gap-2">
                    <GlobeIcon />
                    <span>Public</span>
                  </div>
                  {visibilityType === "public" ? <CheckCircleFillIcon /> : null}
                </DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>

          <DropdownMenuItem
            className="cursor-pointer"
            disabled={visibilityType !== "public" || chat.mode !== "chat"}
            onClick={() => {
              if (visibilityType === "public" && chat.mode === "chat") {
                onManageSecurity(chat);
              }
            }}
            title={
              visibilityType === "public"
                ? chat.mode === "chat"
                  ? undefined
                  : "Disponible uniquement pour les conversations classiques"
                : "Disponible uniquement pour les conversations publiques"
            }
          >
            <span className="inline-flex shrink-0">
              <LockIcon size={16} />
            </span>
            <span className="whitespace-nowrap">
              {chat.isSecure
                ? "Modifier le code PIN"
                : "Sécuriser la conversation"}
            </span>
          </DropdownMenuItem>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="cursor-pointer">
              <FolderIcon className="size-4 shrink-0" />
              <span>Dossier</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent>
                <DropdownMenuItem onClick={() => handleMoveToProject(null)}>
                  Sans dossier
                </DropdownMenuItem>
                {projects?.map((p) => (
                  <DropdownMenuItem
                    className="flex items-center justify-between gap-2"
                    key={p.id}
                    onClick={() => handleMoveToProject(p.id)}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <ProjectIcon className="size-4 shrink-0" name={p.icon} />
                      <span className="truncate">{p.name}</span>
                    </div>
                    {(chat as any).projectId === p.id && (
                      <CheckIcon className="size-3.5 text-primary shrink-0" />
                    )}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>

          <DropdownMenuItem
            className="cursor-pointer"
            onClick={handleTogglePin}
          >
            {(chat as any).pinned ? (
              <PinOffIcon className="size-4" />
            ) : (
              <PinIcon className="size-4" />
            )}
            <span>{(chat as any).pinned ? "Désépingler" : "Épingler"}</span>
          </DropdownMenuItem>

          <DropdownMenuItem
            className="cursor-pointer"
            onClick={handleToggleArchive}
          >
            {(chat as any).isArchived ? (
              <ArchiveRestoreIcon className="size-4" />
            ) : (
              <ArchiveIcon className="size-4" />
            )}
            <span>{(chat as any).isArchived ? "Désarchiver" : "Archiver"}</span>
          </DropdownMenuItem>

          <DropdownMenuSeparator />

          <DropdownMenuItem
            onSelect={() => {
              handleDelete();
            }}
            variant="destructive"
          >
            <TrashIcon />
            <span>Supprimer</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
};

export const ChatItem = memo(PureChatItem, (prevProps, nextProps) => {
  if (prevProps.isActive !== nextProps.isActive) {
    return false;
  }
  if (prevProps.chat.id !== nextProps.chat.id) {
    return false;
  }
  if (prevProps.chat.title !== nextProps.chat.title) {
    return false;
  }
  if ((prevProps.chat as any).projectId !== (nextProps.chat as any).projectId) {
    return false;
  }
  if ((prevProps.chat as any).pinned !== (nextProps.chat as any).pinned) {
    return false;
  }
  if (
    String((prevProps.chat as any).lastMessageAt ?? "") !==
    String((nextProps.chat as any).lastMessageAt ?? "")
  ) {
    return false;
  }
  if ((prevProps.chat as any).agentId !== (nextProps.chat as any).agentId) {
    return false;
  }
  if ((prevProps.chat as any).agentIcon !== (nextProps.chat as any).agentIcon) {
    return false;
  }
  if (
    (prevProps.chat as any).agentColor !== (nextProps.chat as any).agentColor
  ) {
    return false;
  }
  if ((prevProps.chat as any).isSecure !== (nextProps.chat as any).isSecure) {
    return false;
  }
  if (prevProps.projects !== nextProps.projects) {
    return false;
  }
  return true;
});
