"use client";

import {
  ChevronDownIcon,
  CompassIcon,
  HomeIcon,
  KeyboardIcon,
  LibraryIcon,
  ListMusicIcon,
  MenuIcon,
  PinIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  SparklesIcon,
  XIcon,
} from "@mdevs/icons";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { AppMenuItems } from "@/components/common/app-menu-items";
import { MusicBrandLogo } from "@/components/music/music-brand-logo";
import { useMusicPlayer } from "@/components/music/music-player-provider";
import {
  MAI_MUSIC_SHORTCUTS_DIALOG_EVENT,
  MusicShortcutsDialog,
} from "@/components/music/music-shortcuts-dialog";

const MusicAiPanel = dynamic(
  () =>
    import("@/components/music/music-ai-panel").then((mod) => mod.MusicAiPanel),
  { ssr: false }
);

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useIsDesktopApp } from "@/hooks/use-is-desktop-app";
import {
  MAI_MUSIC_AI_PANEL_EVENT,
  type MaiMusicAiPanelEventDetail,
  type MusicPlaylistDetailDTO,
  type MusicPlaylistDTO,
  type MusicTrackDTO,
} from "@/lib/music/types";
import { cn, fetcher } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/music", icon: HomeIcon, label: "Accueil" },
  { href: "/music/search", icon: SearchIcon, label: "Recherche" },
  { href: "/music/mixes", icon: CompassIcon, label: "Mix & Radio" },
  { href: "/music/library", icon: LibraryIcon, label: "Bibliothèque" },
] as const;

export function MusicShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { isDesktop } = useIsDesktopApp();
  const { currentTrack, playQueue } = useMusicPlayer();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [aiPanelMounted, setAiPanelMounted] = useState(false);
  const [pendingAiPrompt, setPendingAiPrompt] = useState<{
    autoSend: boolean;
    mentionPlaylist?: MusicPlaylistDTO | null;
    mentionTrack?: MusicTrackDTO | null;
    prompt?: string | null;
  } | null>(null);
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [newPlaylistTitle, setNewPlaylistTitle] = useState("");
  const [showNewForm, setShowNewForm] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  useEffect(() => {
    const handleShortcutsEvent = () => {
      setShortcutsOpen((prev) => !prev);
    };
    window.addEventListener(
      MAI_MUSIC_SHORTCUTS_DIALOG_EVENT,
      handleShortcutsEvent
    );
    return () =>
      window.removeEventListener(
        MAI_MUSIC_SHORTCUTS_DIALOG_EVENT,
        handleShortcutsEvent
      );
  }, []);

  const toggleAiPanel = useCallback((next?: boolean) => {
    setAiPanelOpen((prev) => {
      const value = next ?? !prev;
      if (value) {
        setAiPanelMounted(true);
      }
      return value;
    });
  }, []);

  // Permet aux pages Music (Accueil, Bibliothèque, Playlist) d'ouvrir le panneau mAI
  useEffect(() => {
    function handlePanelEvent(event: Event) {
      const detail = (event as CustomEvent<MaiMusicAiPanelEventDetail>).detail;
      const nextOpen = detail?.open ?? true;
      toggleAiPanel(nextOpen);
      if (detail?.prompt || detail?.mentionTrack || detail?.mentionPlaylist) {
        setPendingAiPrompt({
          autoSend: Boolean(detail.autoSend),
          mentionPlaylist: detail.mentionPlaylist ?? null,
          mentionTrack: detail.mentionTrack ?? null,
          prompt: detail.prompt ?? null,
        });
      }
    }
    window.addEventListener(MAI_MUSIC_AI_PANEL_EVENT, handlePanelEvent);
    return () =>
      window.removeEventListener(MAI_MUSIC_AI_PANEL_EVENT, handlePanelEvent);
  }, [toggleAiPanel]);

  const consumePendingAiPrompt = useCallback(() => {
    setPendingAiPrompt(null);
  }, []);

  const { data: playlistsData, mutate: mutatePlaylists } = useSWR<{
    playlists: MusicPlaylistDTO[];
  }>("/api/music/playlists", fetcher, { revalidateOnFocus: false });
  const { data: musicPrefs } = useSWR<{ pinnedPlaylistIds?: string[] }>(
    "/api/music/preferences",
    fetcher,
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );

  const pinnedSet = new Set(musicPrefs?.pinnedPlaylistIds ?? []);
  const userPlaylists = (playlistsData?.playlists ?? [])
    .filter((p) => p.isOwner && !p.isOfficial)
    .sort((a, b) => Number(pinnedSet.has(b.id)) - Number(pinnedSet.has(a.id)));

  async function handleQuickPlayPlaylist(playlistId: string) {
    try {
      const res = await fetch(
        `/api/music/playlists/${encodeURIComponent(playlistId)}`
      );
      const payload = (await res.json().catch(() => ({}))) as {
        playlist?: MusicPlaylistDetailDTO;
      };
      if (payload.playlist?.tracks.length) {
        playQueue(payload.playlist.tracks, 0);
      } else {
        toast.info("Cette playlist ne contient pas encore de piste.");
      }
    } catch {
      toast.error("Impossible de lancer cette playlist.");
    }
  }

  async function handleQuickCreatePlaylist(event: React.FormEvent) {
    event.preventDefault();
    const title = newPlaylistTitle.trim();
    if (!title) return;
    setCreatingPlaylist(true);
    try {
      const res = await fetch("/api/music/playlists", {
        body: JSON.stringify({ title }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        playlist?: { id: string; title: string };
      };
      if (!res.ok || !data.playlist) {
        toast.error(data.message ?? "Impossible de créer la playlist.");
        return;
      }
      setNewPlaylistTitle("");
      setShowNewForm(false);
      await mutatePlaylists();
      toast.success(`Playlist « ${data.playlist.title} » créée.`);
      router.push(`/music/playlists/${data.playlist.id}`);
      setMobileNavOpen(false);
    } finally {
      setCreatingPlaylist(false);
    }
  }

  const sidebarContent = (
    <div className="flex h-full flex-col gap-4 p-3">
      {/* Sélecteur d'espaces mAI (bascule fluide sans couper la musique) */}
      <div className="flex items-center justify-between gap-2 px-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="flex cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-muted/70"
              type="button"
            >
              <MusicBrandLogo className="size-7" />
              <span className="text-sm font-semibold tracking-tight text-foreground">
                mAI Music
              </span>
              <ChevronDownIcon className="size-3.5 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64 p-1.5">
            <AppMenuItems
              currentApp="music"
              isAuthenticated
              isDesktop={isDesktop}
              onSelectApp={(_key, path) => {
                setMobileNavOpen(false);
                router.push(path);
              }}
            />
          </DropdownMenuContent>
        </DropdownMenu>

        {mobileNavOpen ? (
          <Button
            aria-label="Fermer la navigation"
            className="md:hidden"
            onClick={() => setMobileNavOpen(false)}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <XIcon className="size-4" />
          </Button>
        ) : null}
      </div>

      {/* Navigation principale Music */}
      <nav aria-label="Navigation mAI Music" className="space-y-1">
        {NAV_ITEMS.map((item) => {
          const active =
            item.href === "/music"
              ? pathname === "/music"
              : Boolean(pathname?.startsWith(item.href));
          const Icon = item.icon;
          return (
            <Link
              className={cn(
                "flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors",
                active
                  ? "bg-muted font-semibold text-foreground"
                  : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
              )}
              href={item.href}
              key={item.href}
              onClick={() => setMobileNavOpen(false)}
            >
              <Icon className="size-4 shrink-0" />
              <span>{item.label}</span>
            </Link>
          );
        })}

        <button
          aria-expanded={aiPanelOpen}
          aria-label="mAI"
          className={cn(
            "flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition-colors",
            aiPanelOpen
              ? "bg-muted font-semibold text-foreground"
              : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
          )}
          onClick={() => {
            toggleAiPanel();
            setMobileNavOpen(false);
          }}
          type="button"
        >
          <span className="flex items-center gap-2.5">
            <SparklesIcon className="size-4 shrink-0" />
            <span>mAI</span>
          </span>
          <span
            className={cn(
              "rounded-full px-1.5 py-0.5 text-[10px] font-medium",
              aiPanelOpen
                ? "bg-success/15 text-success"
                : "bg-muted text-muted-foreground"
            )}
          >
            {aiPanelOpen ? "Actif" : "Ouvrir"}
          </span>
        </button>
      </nav>

      {/* Playlists personnelles */}
      <div className="flex min-h-0 flex-1 flex-col border-t border-border/50 pt-3">
        <div className="mb-2 flex items-center justify-between px-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Mes playlists
          </span>
          <button
            aria-label="Créer une playlist"
            className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => setShowNewForm((v) => !v)}
            type="button"
          >
            <PlusIcon className="size-3.5" />
          </button>
        </div>

        {showNewForm ? (
          <form
            className="mb-2 space-y-1.5 px-1"
            onSubmit={(e) => void handleQuickCreatePlaylist(e)}
          >
            <input
              aria-label="Nom de la nouvelle playlist"
              className="field-input w-full text-xs"
              maxLength={120}
              onChange={(e) => setNewPlaylistTitle(e.target.value)}
              placeholder="Nom de la playlist…"
              type="text"
              value={newPlaylistTitle}
            />
            <div className="flex gap-1.5">
              <Button
                className="flex-1"
                disabled={creatingPlaylist || !newPlaylistTitle.trim()}
                size="sm"
                type="submit"
              >
                Créer
              </Button>
              <Button
                onClick={() => setShowNewForm(false)}
                size="sm"
                type="button"
                variant="outline"
              >
                Annuler
              </Button>
            </div>
          </form>
        ) : null}

        <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
          {userPlaylists.length === 0 ? (
            <p className="px-2 py-1 text-xs text-muted-foreground">
              Aucune playlist personnelle.
            </p>
          ) : (
            userPlaylists.map((playlist) => {
              const active = pathname === `/music/playlists/${playlist.id}`;
              const isPinned = pinnedSet.has(playlist.id);
              return (
                <div
                  className={cn(
                    "group flex items-center gap-1 rounded-lg px-2 py-1 text-xs transition-colors",
                    active
                      ? "bg-muted font-medium text-foreground"
                      : "text-muted-foreground hover:bg-muted/40 hover:text-foreground"
                  )}
                  key={playlist.id}
                >
                  <Link
                    className="flex min-w-0 flex-1 items-center gap-2 py-0.5"
                    href={`/music/playlists/${playlist.id}`}
                    onClick={() => setMobileNavOpen(false)}
                  >
                    {isPinned ? (
                      <PinIcon className="size-3 shrink-0 text-warning" />
                    ) : (
                      <ListMusicIcon className="size-3.5 shrink-0" />
                    )}
                    <span className="flex-1 truncate">{playlist.title}</span>
                    <span className="text-[10.5px] opacity-70">
                      {playlist.trackCount}
                    </span>
                  </Link>
                  {playlist.trackCount > 0 ? (
                    <button
                      aria-label={`Lire ${playlist.title}`}
                      className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded opacity-0 transition-opacity hover:bg-background group-hover:opacity-100"
                      onClick={() => void handleQuickPlayPlaylist(playlist.id)}
                      title="Lancer la lecture"
                      type="button"
                    >
                      <PlayIcon className="size-3" />
                    </button>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Retour rapide vers mAI Chat sans interrompre l'écoute */}
      <div className="border-t border-border/50 pt-2">
        <Link
          className="flex items-center justify-between rounded-xl border border-border/60 bg-background/60 px-3 py-2 text-xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
          href="/"
        >
          <span>Continuer sur mAI Chat</span>
          <span className="text-[10px] font-medium text-info">
            En parallèle
          </span>
        </Link>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-dvh w-full bg-background text-foreground">
      {/* Barre latérale desktop */}
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh w-64 shrink-0 border-r border-border/50 bg-sidebar md:block",
          currentTrack ? "pb-24" : ""
        )}
      >
        {sidebarContent}
      </aside>

      {/* Tiroir mobile */}
      {mobileNavOpen ? (
        <div className="fixed inset-0 z-50 flex bg-background/60 backdrop-blur-xs md:hidden">
          <aside className="h-full w-72 border-r border-border/60 bg-sidebar shadow-xl">
            {sidebarContent}
          </aside>
          <button
            aria-label="Fermer le menu"
            className="flex-1"
            onClick={() => setMobileNavOpen(false)}
            type="button"
          />
        </div>
      ) : null}

      {/* Zone de contenu principale */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-border/40 bg-background/90 px-3 py-2 pt-[calc(env(safe-area-inset-top)+0.5rem)] backdrop-blur-md md:hidden">
          <Button
            aria-label="Ouvrir le menu Music"
            className="min-h-10 min-w-10 touch-manipulation"
            onClick={() => setMobileNavOpen(true)}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <MenuIcon className="size-5" />
          </Button>
          <Link
            className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold"
            href="/music"
          >
            <MusicBrandLogo
              className="size-5 rounded-md"
              iconClassName="size-3"
            />
            mAI Music
          </Link>
          <div className="flex items-center gap-1.5">
            <Button
              aria-label="Ouvrir mAI"
              className="min-h-10 touch-manipulation"
              onClick={() => toggleAiPanel()}
              size="sm"
              type="button"
              variant={aiPanelOpen ? "default" : "outline"}
            >
              <SparklesIcon className="mr-1 size-3.5" />
              mAI
            </Button>
          </div>
        </header>

        {/* Barre utilitaire discrète sur desktop pour ouvrir/fermer mAI et les raccourcis */}
        <div className="hidden items-center justify-end gap-2 border-b border-border/40 bg-background/80 px-6 py-2 backdrop-blur-md md:flex">
          <Button
            aria-label="Raccourcis clavier"
            onClick={() => setShortcutsOpen(true)}
            size="sm"
            title="Raccourcis clavier (?)"
            type="button"
            variant="ghost"
          >
            <KeyboardIcon className="mr-1.5 size-3.5" />
            Raccourcis
          </Button>
          <Button
            aria-expanded={aiPanelOpen}
            aria-label={aiPanelOpen ? "Masquer mAI" : "Ouvrir mAI"}
            onClick={() => toggleAiPanel()}
            size="sm"
            type="button"
            variant={aiPanelOpen ? "secondary" : "outline"}
          >
            <SparklesIcon className="mr-1.5 size-3.5" />
            mAI
          </Button>
        </div>

        <main
          className={cn(
            "w-full flex-1 px-4 py-5 md:px-6 md:py-6 lg:px-8",
            currentTrack ? "pb-44 md:pb-32" : "pb-10"
          )}
        >
          {children}
        </main>
        <MusicShortcutsDialog
          onClose={() => setShortcutsOpen(false)}
          open={shortcutsOpen}
        />
      </div>

      {/* Panneau mAI unique : tiroir superposé sur écrans compacts, panneau docké à droite sur grand écran */}
      {aiPanelMounted ? (
        <>
          {aiPanelOpen ? (
            <button
              aria-label="Fermer mAI"
              className="fixed inset-0 z-40 bg-background/60 backdrop-blur-xs lg:hidden"
              onClick={() => toggleAiPanel(false)}
              type="button"
            />
          ) : null}
          <aside
            className={cn(
              "fixed inset-y-0 right-0 z-50 h-dvh w-full max-w-md border-l border-border/60 bg-sidebar shadow-xl lg:sticky lg:inset-auto lg:top-0 lg:z-auto lg:w-[380px] lg:max-w-none lg:shrink-0 lg:border-border/50 lg:shadow-none xl:w-[420px]",
              !aiPanelOpen && "hidden"
            )}
          >
            <MusicAiPanel
              initialMentionPlaylist={pendingAiPrompt?.mentionPlaylist}
              initialMentionTrack={pendingAiPrompt?.mentionTrack}
              initialPrompt={pendingAiPrompt?.prompt}
              onClose={() => toggleAiPanel(false)}
              onConsumeInitialPrompt={consumePendingAiPrompt}
              shouldAutoSend={pendingAiPrompt?.autoSend}
            />
          </aside>
        </>
      ) : null}
    </div>
  );
}
