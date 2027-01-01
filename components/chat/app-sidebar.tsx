"use client";

import {
  ArchiveIcon,
  ArrowRightIcon,
  CalendarClockIcon,
  ChevronDownIcon,
  FileTextIcon,
  FolderKanbanIcon,
  LibraryIcon,
  MoreHorizontalIcon,
  PanelLeftIcon,
  PenSquareIcon,
  PlusIcon,
  PuzzleIcon,
  SearchIcon,
  SparklesIcon,
  UsersIcon,
} from "@mdevs/icons";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { BotGlyph } from "@/components/agents/bot-avatar";
import { ProjectIcon } from "@/components/chat/project-icon";
import { SearchDialog } from "@/components/chat/search-dialog";
import { SidebarHistory } from "@/components/chat/sidebar-history";
import { SidebarUserNav } from "@/components/chat/sidebar-user-nav";
import { AppMenuItems } from "@/components/common/app-menu-items";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { useActiveChat } from "@/hooks/use-active-chat";
import { useAgentMode } from "@/hooks/use-agent-mode";
import { useIsDesktopApp } from "@/hooks/use-is-desktop-app";
import { useProjects } from "@/hooks/use-projects";
import { appKeyFromPath } from "@/lib/apps/catalog";
import type { MaiUser } from "@/lib/auth/session";
import { pagePath } from "@/lib/client/api-endpoints";
import type { PageListResponse } from "@/lib/pages/types";
import { cn, fetcher } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

function SidebarProjects() {
  const { projects: allProjects, isLoading } = useProjects();
  const projects = allProjects.slice(0, 6);

  if (isLoading) {
    return (
      <SidebarGroup className="py-1 group-data-[collapsible=icon]:hidden">
        <div className="flex items-center justify-between px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          <span>Projets</span>
          <Link
            aria-label="Gérer les projets"
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
            href="/projects"
          >
            <PlusIcon className="size-3.5" />
          </Link>
        </div>
        <div className="flex flex-col gap-1 px-2 py-1">
          <div className="h-6 w-full animate-pulse rounded bg-sidebar-foreground/[0.06]" />
          <div className="h-6 w-3/4 animate-pulse rounded bg-sidebar-foreground/[0.06]" />
        </div>
      </SidebarGroup>
    );
  }

  if (projects.length === 0) {
    return (
      <SidebarGroup className="py-1 group-data-[collapsible=icon]:hidden">
        <div className="flex items-center justify-between px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          <span>Projets</span>
          <Link
            aria-label="Gérer les projets"
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
            href="/projects"
          >
            <PlusIcon className="size-3.5" />
          </Link>
        </div>
      </SidebarGroup>
    );
  }
  return (
    <SidebarGroup className="py-1 group-data-[collapsible=icon]:hidden">
      <div className="flex items-center justify-between px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        <span>Projets</span>
        <Link
          aria-label="Gérer les projets"
          className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
          href="/projects"
        >
          <PlusIcon className="size-3.5" />
        </Link>
      </div>
      <SidebarGroupContent>
        <SidebarMenu>
          {projects.map((p) => {
            const totalItems = (p.chatCount ?? 0) + (p.pageCount ?? 0);
            const isShared = (p.memberCount ?? 1) > 1 || p.role !== "owner";
            return (
              <SidebarMenuItem key={p.id}>
                <SidebarMenuButton
                  asChild
                  className="h-7 rounded-lg text-[13px] text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                  tooltip={`${p.name} (${p.chatCount ?? 0} discussions, ${p.pageCount ?? 0} pages)`}
                >
                  <Link href={`/projects/${p.id}`}>
                    <ProjectIcon
                      className="size-3.5 shrink-0"
                      name={p.icon}
                      style={{ color: p.color }}
                    />
                    <span className="truncate">{p.name}</span>
                    {isShared ? (
                      <UsersIcon className="size-3 shrink-0 text-muted-foreground/70" />
                    ) : null}
                    <span className="ml-auto text-[11px] text-muted-foreground">
                      {totalItems}
                    </span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              className="h-7 rounded-lg text-[12px] text-muted-foreground hover:text-foreground"
            >
              <Link
                className="flex items-center gap-1.5 justify-between"
                href="/projects"
              >
                <span>Tous les projets &amp; pages</span>
                <ArrowRightIcon className="size-3" />
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function SidebarStandalonePages() {
  const { data } = useSWR<PageListResponse>(
    "/api/pages?projectId=none",
    fetcher,
    {
      dedupingInterval: 30_000,
      revalidateOnFocus: false,
    }
  );
  const pages = (data?.pages ?? []).slice(0, 5);

  if (pages.length === 0) {
    return null;
  }

  return (
    <SidebarGroup className="py-1 group-data-[collapsible=icon]:hidden">
      <div className="flex items-center justify-between px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        <span>Pages hors projet</span>
        <Link
          aria-label="Nouvelle page"
          className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
          href="/projects?tab=pages&newPage=1"
          title="Nouvelle Page (Ctrl+Shift+G)"
        >
          <PlusIcon className="size-3.5" />
        </Link>
      </div>
      <SidebarGroupContent>
        <SidebarMenu>
          {pages.map((p) => (
            <SidebarMenuItem key={p.id}>
              <SidebarMenuButton
                asChild
                className="h-7 rounded-lg text-[13px] text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                tooltip={p.title}
              >
                <Link href={`/pages/${p.id}`}>
                  <FileTextIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{p.title}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              className="h-7 rounded-lg text-[12px] text-muted-foreground hover:text-foreground"
            >
              <Link
                className="flex items-center justify-between gap-1.5"
                href="/projects?tab=pages"
              >
                <span>Toutes les pages</span>
                <ArrowRightIcon className="size-3" />
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function SidebarNavCollapsible({
  children,
  dropdownItems,
  icon: Icon,
  isActive = false,
  isOpen = false,
  label,
  onOpenChange,
  tooltip,
}: {
  children: React.ReactNode;
  dropdownItems?: React.ReactNode;
  icon: React.ComponentType<{ className?: string }>;
  isActive?: boolean;
  isOpen?: boolean;
  label: string;
  onOpenChange?: (open: boolean) => void;
  tooltip: string;
}) {
  const { state, isMobile } = useSidebar();
  const isIconMode = state === "collapsed" && !isMobile;

  if (isIconMode) {
    return (
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              aria-label={label}
              className={cn(
                "h-8 rounded-lg text-[13px] text-sidebar-foreground/70 transition-colors duration-150 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-foreground",
                isActive && "text-sidebar-foreground font-medium"
              )}
              tooltip={tooltip}
            >
              <Icon className={cn("size-4", isActive && "text-primary")} />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="w-52 p-1.5 shadow-xl border border-sidebar-border bg-sidebar"
            side="right"
          >
            <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {label}
            </div>
            <DropdownMenuSeparator />
            {dropdownItems}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    );
  }

  return (
    <Collapsible
      className="group/collapsible"
      onOpenChange={onOpenChange}
      open={isOpen}
    >
      <SidebarMenuItem>
        <CollapsibleTrigger asChild>
          <SidebarMenuButton
            className={cn(
              "h-8 rounded-lg text-[13px] text-sidebar-foreground/70 transition-colors duration-150 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground w-full justify-between",
              isActive &&
                "font-medium text-sidebar-foreground bg-sidebar-accent/30"
            )}
            tooltip={tooltip}
          >
            <div className="flex items-center gap-2">
              <Icon className={cn("size-4", isActive && "text-primary")} />
              <span>{label}</span>
            </div>
            <ChevronDownIcon className="size-3.5 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-180 text-sidebar-foreground/50" />
          </SidebarMenuButton>
        </CollapsibleTrigger>
        <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
          <SidebarMenuSub className="mx-3 flex min-w-0 flex-col gap-1 border-l border-sidebar-border px-2 py-1 my-0.5">
            {children}
          </SidebarMenuSub>
        </CollapsibleContent>
      </SidebarMenuItem>
    </Collapsible>
  );
}

export function AppSidebar({
  hasDeadSession,
  user,
}: {
  hasDeadSession?: boolean;
  user?: MaiUser | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { setOpenMobile, toggleSidebar } = useSidebar();

  const { isDesktop } = useIsDesktopApp();
  type NavMenuKey = "plus";
  const [openMenu, setOpenMenu] = useState<NavMenuKey | null>(null);

  // Même prédicat que `ChatHost` : sur ces routes, `ChatHeader` est monté et
  // porte l'unique déclencheur de la barre. Ailleurs, il n'existe pas, donc
  // le déclencheur interne doit rester disponible.
  const isChatRoute =
    pathname === "/" || Boolean(pathname?.startsWith("/chat"));
  const isSearchActive = Boolean(pathname?.startsWith("/search"));
  const isCreationActive = Boolean(
    pathname?.startsWith("/creation") ||
      pathname?.startsWith("/images") ||
      pathname?.startsWith("/audio")
  );
  const isToolsActive = Boolean(
    pathname?.startsWith("/tools") ||
      pathname?.startsWith("/skills") ||
      pathname?.startsWith("/mcp")
  );
  // « Plus » regroupe Messages archivés et Planification. Paramètres vit dans
  // le menu du compte, pour ne pas entretenir deux entrées vers la même page.
  const isPlusActive = Boolean(
    pathname?.startsWith("/archived") || pathname?.startsWith("/planning")
  );
  const _isLibraryActive = pathname?.startsWith("/library");

  const { resetChat } = useActiveChat();
  const { setMode } = useAgentMode();

  const handleNavClick = useCallback(() => {
    setOpenMobile(false);
    setOpenMenu(null);
  }, [setOpenMobile]);

  const _closeMobile = useCallback(() => {
    setOpenMobile(false);
  }, [setOpenMobile]);

  useEffect(() => {
    setOpenMobile(false);
    setOpenMenu(null);
  }, [setOpenMobile]);

  const handleToggleSidebar = useCallback(() => {
    toggleSidebar();
  }, [toggleSidebar]);

  const _handleGoHome = useCallback(() => {
    handleNavClick();
    setMode("chat");
    resetChat();
    router.push("/");
  }, [handleNavClick, resetChat, router, setMode]);

  // Sélecteur d'application du logo (mAI / Site / Vibe / Code). Seule
  // l'application courante est cochée : le réglage « Menu favori » décide de
  // l'écran ouvert après connexion, sans ajouter une seconde coche qui
  // laissait croire que deux applications étaient actives.
  const currentApp = appKeyFromPath(pathname);

  const isUserLoggedIn = Boolean(user && !hasDeadSession);

  /**
   * État d'authentification tel que le menu doit le lire.
   *
   * `undefined` = inconnu : une session morte est en cours de reprise, et
   * afficher un cadenas sur toutes les applications serait une accusation
   * fausse. Un visiteur anonyme, lui, ne peut pas basculer vers les autres
   * applications : le cadenas le dit.
   */
  const sidebarAuthState: boolean | undefined = isUserLoggedIn
    ? true
    : hasDeadSession
      ? undefined
      : false;

  const handleAppSelect = useCallback(
    (path: string) => {
      handleNavClick();

      // Bloquer le changement d'application si non connecté à son compte mAI
      if (!isUserLoggedIn) {
        toast.error(
          "Veuillez vous connecter à votre compte mAI pour changer d'application.",
          {
            action: {
              label: "Connexion",
              onClick: () => router.push("/login"),
            },
            duration: 5000,
          }
        );
        return;
      }

      if (path !== "/") {
        router.push(path);
        return;
      }
      // Retour à mAI (Web classique) : purge du brouillon et de la conversation active
      setMode("chat");
      resetChat();
      router.push("/");
    },
    [handleNavClick, isUserLoggedIn, resetChat, router, setMode]
  );

  const handleNewChat = useCallback(() => {
    handleNavClick();
    setMode("chat");
    resetChat();
    router.push("/");
  }, [handleNavClick, resetChat, router, setMode]);

  // La page de recherche est un ÉCRAN, pas une modale : on referme la barre
  // mobile puis on navigue. La modale de recherche rapide (⌘K, `/search`,
  // bouton d'attache du compositeur) reste en place pour qui la demande
  // explicitement.
  const handleOpenSearch = useCallback(() => {
    handleNavClick();
    router.push(pagePath("/recherche"));
  }, [handleNavClick, router]);

  // La navigation du site remplace cette barre, mais tous les hooks doivent
  // rester appelés lors des allers-retours entre le chat et /site.
  // Sur /may, aucune barre latérale de conversations : interface messages
  // uniquement, avec accès recherche, épingles et paramètres dans l'en-tête.
  if (pathname?.startsWith("/site") || pathname?.startsWith("/may")) {
    return null;
  }

  return (
    <>
      <Sidebar collapsible="icon">
        <SidebarHeader className="pb-0 pt-3">
          <SidebarMenu>
            <SidebarMenuItem className="flex flex-row items-center justify-between">
              <div className="group/logo relative flex items-center justify-center">
                {/* Le logo ouvre le sélecteur d'applications (mAI, Site, Vibe,
                    Code) : c'est le point d'entrée transverse de la suite, pas
                    un raccourci vers l'accueil. Le DropdownMenu enveloppe le
                    SidebarMenuButton (et non l'inverse) : asChild propage la
                    ref et les props Radix sur le bouton réel. */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <SidebarMenuButton
                      className="size-8 !px-0 items-center justify-center group-data-[collapsible=icon]:group-hover/logo:opacity-0"
                      data-testid="app-switcher"
                      tooltip="Applications mAI"
                    >
                      <Image
                        alt="mAI"
                        className="rounded-md"
                        height={22}
                        src="/logo.png"
                        width={22}
                      />
                    </SidebarMenuButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="start"
                    className="w-64 p-1.5 shadow-xl border border-sidebar-border bg-sidebar"
                    side="bottom"
                  >
                    <AppMenuItems
                      currentApp={currentApp}
                      isAuthenticated={sidebarAuthState}
                      isDesktop={isDesktop}
                      onSelectApp={(_key, path) => {
                        handleAppSelect(path);
                      }}
                    />
                  </DropdownMenuContent>
                </DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <SidebarMenuButton
                      className="pointer-events-none absolute inset-0 size-8 opacity-0 group-data-[collapsible=icon]:pointer-events-auto group-data-[collapsible=icon]:group-hover/logo:opacity-100"
                      onClick={handleToggleSidebar}
                    >
                      <PanelLeftIcon className="size-4" />
                    </SidebarMenuButton>
                  </TooltipTrigger>
                  <TooltipContent className="hidden md:block" side="right">
                    Ouvrir la barre latérale
                  </TooltipContent>
                </Tooltip>
              </div>
              {/* Le nom « mAI ⌄ » ouvre le même sélecteur : un clic sur la
                  marque ne doit pas surprendre en changeant de page, il
                  présente le choix (parcours type ChatGPT/Codex). */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    className="group-data-[collapsible=icon]:hidden flex items-center gap-1.5 cursor-pointer rounded-md text-left"
                    title="Choisir l'application mAI"
                    type="button"
                  >
                    <span className="font-bold text-sm tracking-tight text-foreground hover:text-primary transition-colors">
                      mAI
                    </span>
                    <span className="text-[10px] uppercase font-semibold px-1.5 py-0.2 rounded bg-muted text-muted-foreground hover:bg-primary/15 hover:text-primary transition-colors">
                      Web
                    </span>
                    <ChevronDownIcon className="size-3.5 text-muted-foreground" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-64 p-1.5 shadow-xl border border-sidebar-border bg-sidebar"
                >
                  <AppMenuItems
                    currentApp={currentApp}
                    isAuthenticated={sidebarAuthState}
                    isDesktop={isDesktop}
                    onSelectApp={(_key, path) => {
                      handleAppSelect(path);
                    }}
                  />
                </DropdownMenuContent>
              </DropdownMenu>
              {/* La recherche est une PAGE, pas une modale : l'icône tient à
                  côté du bouton de rétractation, hors de la liste de navigation.
                  En mode icône, la cellule du logo redevient ce bouton — l'icône
                  de recherche disparaît donc avec le reste de l'en-tête. */}
              <div className="group-data-[collapsible=icon]:hidden flex items-center">
                <Button
                  aria-label="Rechercher dans mon compte"
                  className="text-sidebar-foreground/60 transition-colors duration-150 hover:text-sidebar-foreground"
                  onClick={handleOpenSearch}
                  size="icon-sm"
                  title="Rechercher dans mon compte"
                  variant="ghost"
                >
                  <SearchIcon />
                </Button>
                {isChatRoute ? null : (
                  <SidebarTrigger
                    aria-label="Afficher ou réduire la barre latérale"
                    className="text-sidebar-foreground/60 transition-colors duration-150 hover:text-sidebar-foreground"
                  />
                )}
              </div>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup className="pt-2">
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    className="h-8 rounded-lg border border-sidebar-border text-[13px] text-sidebar-foreground/80 transition-colors duration-150 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                    data-onboarding="new-chat"
                    onClick={handleNewChat}
                    tooltip="Nouvelle discussion (Ctrl+Shift+N)"
                  >
                    <PenSquareIcon className="size-4" />
                    <span className="font-medium">Nouvelle discussion</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>

                {/* 1. Projets & Pages (fusionnés) : avant la Bibliothèque. */}
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    className="h-8 rounded-lg text-[13px] text-sidebar-foreground/70 transition-colors duration-150 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                    isActive={Boolean(
                      pathname?.startsWith("/projects") ||
                        pathname?.startsWith("/pages")
                    )}
                    tooltip="Projets & Pages (Ctrl+Shift+P)"
                  >
                    <Link
                      data-onboarding="nav-projects"
                      href="/projects"
                      onClick={handleNavClick}
                    >
                      <FolderKanbanIcon className="size-4" />
                      <span>Projets &amp; Pages</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>

                {/* 2. Bibliothèque : le stockage central des fichiers et
                    contenus générés (ex « Stockage »). */}
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    className="h-8 rounded-lg text-[13px] text-sidebar-foreground/70 transition-colors duration-150 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                    tooltip="Bibliothèque (Ctrl+Shift+L)"
                  >
                    <Link
                      data-onboarding="nav-library"
                      href="/library"
                      onClick={handleNavClick}
                    >
                      <LibraryIcon className="size-4" />
                      <span>Bibliothèque</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>

                {/* 4. mAI Search (moteur de recherche web & résumé IA) */}
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    className="h-8 rounded-lg text-[13px] text-sidebar-foreground/70 transition-colors duration-150 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                    isActive={isSearchActive}
                    tooltip="Recherche (Ctrl+Shift+S)"
                  >
                    <Link
                      data-onboarding="nav-search"
                      href="/search"
                      onClick={handleNavClick}
                    >
                      <SearchIcon className="size-4" />
                      <span>Recherche</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>

                {/* Une seule entrée : le mode initial vient des paramètres.
                    Même habillage que Bibliothèque : le rounded-lg arrondit
                    aussi le fond actif posé par globals.css. */}
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    className="h-8 rounded-lg text-[13px] text-sidebar-foreground/70 transition-colors duration-150 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                    isActive={isCreationActive}
                    tooltip="Création"
                  >
                    <Link
                      data-onboarding="nav-images"
                      href="/creation"
                      onClick={handleNavClick}
                    >
                      <SparklesIcon className="size-4" />
                      <span>Création</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>

                {/* 5. Modèles d'Agents : ouverts à tous les forfaits, bornés par quota
                    (8 en Free, `getTierAgentLimit`). */}
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    className="h-8 rounded-lg text-[13px] text-sidebar-foreground/70 transition-colors duration-150 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                    tooltip="Modèles d'Agents"
                  >
                    <Link href="/agents" onClick={handleNavClick}>
                      <BotGlyph className="size-4" />
                      <span>Modèles d&apos;Agents</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>

                {/* 6. Applications : Plugins, MCP & Skills sur une page unifiée */}
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    className={cn(
                      "h-8 rounded-lg text-[13px] text-sidebar-foreground/70 transition-colors duration-150 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground",
                      isToolsActive &&
                        "bg-sidebar-accent font-semibold text-sidebar-foreground"
                    )}
                    tooltip="Outils (Plugins, MCP et Skills)"
                  >
                    <Link
                      aria-label="Outils (Plugins, MCP et Skills)"
                      data-onboarding="nav-tools"
                      href="/tools"
                      onClick={handleNavClick}
                    >
                      <PuzzleIcon className="size-4" />
                      <span>Outils</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>

                {/* 7. Plus : Messages archivés et Planification */}
                <SidebarNavCollapsible
                  dropdownItems={
                    <>
                      <DropdownMenuItem
                        asChild
                        className="cursor-pointer text-xs py-1.5"
                      >
                        <Link
                          className="flex items-center gap-2"
                          href="/archived"
                          onClick={handleNavClick}
                        >
                          <ArchiveIcon className="size-4" />
                          <span>Messages Archivés</span>
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        asChild
                        className="cursor-pointer text-xs py-1.5"
                      >
                        <Link
                          className="flex items-center gap-2"
                          href="/planning"
                          onClick={handleNavClick}
                        >
                          <CalendarClockIcon className="size-4" />
                          <span>Planification</span>
                        </Link>
                      </DropdownMenuItem>
                    </>
                  }
                  icon={MoreHorizontalIcon}
                  isActive={isPlusActive}
                  isOpen={openMenu === "plus"}
                  label="Plus"
                  onOpenChange={(open) => setOpenMenu(open ? "plus" : null)}
                  tooltip="Plus (archivés, Planification)"
                >
                  <SidebarMenuSubItem>
                    <SidebarMenuSubButton
                      asChild
                      className="h-7 rounded-lg text-[13px] text-sidebar-foreground/70 transition-colors duration-150 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                      isActive={pathname?.startsWith("/archived")}
                    >
                      <Link href="/archived" onClick={handleNavClick}>
                        <ArchiveIcon className="size-3.5" />
                        <span>Messages Archivés</span>
                      </Link>
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                  <SidebarMenuSubItem>
                    <SidebarMenuSubButton
                      asChild
                      className="h-7 rounded-lg text-[13px] text-sidebar-foreground/70 transition-colors duration-150 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                      isActive={pathname?.startsWith("/planning")}
                    >
                      <Link href="/planning" onClick={handleNavClick}>
                        <CalendarClockIcon className="size-3.5" />
                        <span>Planification</span>
                      </Link>
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                </SidebarNavCollapsible>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>

          {user ? (
            <>
              <SidebarProjects />
              <SidebarStandalonePages />
            </>
          ) : null}

          <SidebarHistory
            hasDeadSession={hasDeadSession}
            user={user ? { email: user.email, id: user.id } : undefined}
          />
        </SidebarContent>

        <SidebarFooter className="border-t border-sidebar-border p-2">
          {user ? <SidebarUserNav user={user} /> : null}
        </SidebarFooter>
      </Sidebar>

      {/* Le panneau mobile fermé démonte ses enfants : la recherche doit
          rester disponible au clavier et depuis le compositeur. */}
      <SearchDialog />
    </>
  );
}
