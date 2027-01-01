"use client";

import {
  FileTextIcon,
  FolderKanbanIcon,
  LayoutGridIcon,
  ListIcon,
  MessageSquareIcon,
  PlusIcon,
  SearchIcon,
  UsersIcon,
} from "@mdevs/icons";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useTheme } from "next-themes";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import useSWRInfinite from "swr/infinite";
import { useDebounceValue } from "usehooks-ts";
import {
  revalidateChatHistories,
  useChatHistoryReset,
} from "@/hooks/revalidate-chat-histories";
import "react-data-grid/lib/styles.css";
import { PageBackButton } from "@/components/chat/page-back-button";
import { ProjectIcon } from "@/components/chat/project-icon";
import { PagesList } from "@/components/pages/pages-list";
import { BulkActionBar } from "@/components/projects/bulk-action-bar";
import { BulkTagDialog } from "@/components/projects/bulk-tag-dialog";
import { CreateProjectDialog } from "@/components/projects/create-project-dialog";
import { DeleteProjectDialog } from "@/components/projects/delete-project-dialog";
import { EditProjectDialog } from "@/components/projects/edit-project-dialog";
import { JoinProjectDialog } from "@/components/projects/join-project-dialog";
import { ProjectShareDialog } from "@/components/projects/project-share-dialog";
import {
  ProjectsGridView,
  type ProjectViewItem,
} from "@/components/projects/projects-grid-view";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ModelCapabilities } from "@/lib/ai/models";
import { extractApiErrorMessage } from "@/lib/api/client-error";
import type { ProjectRole } from "@/lib/projects/permissions";
import { fetcher } from "@/lib/utils";

const ProjectsChatsDataGrid = dynamic(
  () =>
    import("@/components/projects/projects-chats-data-grid").then(
      (module) => module.ProjectsChatsDataGrid
    ),
  { ssr: false }
);

type Project = {
  chatCount?: number;
  color: string;
  createdAt: string;
  customInstructions?: string;
  defaultModel?: string | null;
  description: string;
  icon: string;
  id: string;
  isArchived: boolean;
  memberCount?: number;
  name: string;
  pageCount?: number;
  role?: ProjectRole;
  updatedAt: string;
};

type Chat = {
  createdAt: string;
  id: string;
  isArchived: boolean;
  pinned: boolean;
  projectId: string | null;
  tags: string[];
  title: string;
  visibility: string;
};

type WorkspaceTab = "projects" | "pages" | "chats";
type OwnershipFilter = "all" | "mine" | "shared";

function parseTab(raw: string | null): WorkspaceTab {
  if (raw === "pages" || raw === "chats") {
    return raw;
  }
  return "projects";
}

export default function ProjectsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-sm text-muted-foreground">Chargement…</div>
      }
    >
      <ProjectsPageInner />
    </Suspense>
  );
}

function ProjectsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { resolvedTheme } = useTheme();
  const { data: modelsData } = useSWR<{
    capabilities?: Record<string, ModelCapabilities>;
    models: Array<{ id: string; name?: string }>;
  }>("/api/models", fetcher);
  const availableModels = useMemo(
    () =>
      (modelsData?.models ?? []).map((modele) => ({
        id: modele.id,
        name: modele.name ?? modele.id,
      })),
    [modelsData]
  );

  const [activeTab, setActiveTab] = useState<WorkspaceTab>(() =>
    parseTab(searchParams.get("tab"))
  );
  const [ownershipFilter, setOwnershipFilter] =
    useState<OwnershipFilter>("all");
  const [viewMode, setViewMode] = useState<"grid" | "list">(
    (searchParams.get("view") as "grid" | "list") || "grid"
  );
  const [search, setSearch] = useState(searchParams.get("q") || "");
  const [selectedProjectFilter, setSelectedProjectFilter] = useState<string>(
    searchParams.get("project") || "all"
  );
  const [includeArchived] = useState(searchParams.get("archived") === "true");
  const [tagFilter, setTagFilter] = useState(searchParams.get("tag") || "");
  const [autoCreatePage, setAutoCreatePage] = useState(
    searchParams.get("newPage") === "1"
  );
  const [debouncedSearch] = useDebounceValue(search, 300);
  const [debouncedTag] = useDebounceValue(tagFilter, 300);

  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [sharingProject, setSharingProject] = useState<ProjectViewItem | null>(
    null
  );
  const [editingProject, setEditingProject] = useState<ProjectViewItem | null>(
    null
  );
  const [deleteProjectId, setDeleteProjectId] = useState<string | null>(null);
  const [deleteWithChats, setDeleteWithChats] = useState(false);
  const [creatingPage, setCreatingPage] = useState(false);

  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newIcon, setNewIcon] = useState("folder");
  const [newColor, setNewColor] = useState("#6366f1");
  const [newInstructions, setNewInstructions] = useState("");
  const [newDefaultModel, setNewDefaultModel] = useState("");
  const [selectedChatIds, setSelectedChatIds] = useState<Set<string>>(
    new Set()
  );
  const [bulkTagInput, setBulkTagInput] = useState("");
  const [showBulkTagDialog, setShowBulkTagDialog] = useState(false);

  // Réagit aux navigations rapides (ex. Ctrl+Shift+G → ?tab=pages&newPage=1)
  useEffect(() => {
    const paramTab = searchParams.get("tab");
    if (paramTab) {
      setActiveTab(parseTab(paramTab));
    }
    if (searchParams.get("newPage") === "1") {
      setActiveTab("pages");
      setAutoCreatePage(true);
    }
  }, [searchParams]);

  // Synchronise les filtres dans l'URL (partageable)
  useEffect(() => {
    const params = new URLSearchParams();
    if (activeTab !== "projects") {
      params.set("tab", activeTab);
    }
    if (debouncedSearch) {
      params.set("q", debouncedSearch);
    }
    if (selectedProjectFilter !== "all") {
      params.set("project", selectedProjectFilter);
    }
    if (debouncedTag) {
      params.set("tag", debouncedTag);
    }
    if (includeArchived) {
      params.set("archived", "true");
    }
    if (viewMode !== "grid") {
      params.set("view", viewMode);
    }
    const qs = params.toString();
    router.replace(`/projects${qs ? `?${qs}` : ""}`, { scroll: false });
  }, [
    activeTab,
    debouncedSearch,
    selectedProjectFilter,
    debouncedTag,
    includeArchived,
    viewMode,
    router,
  ]);

  const {
    data: projectsData,
    mutate: mutateProjects,
    isLoading: isProjectsLoading,
    error: projectsError,
  } = useSWR(
    `/api/projects?includeArchived=${includeArchived}${debouncedSearch ? `&search=${encodeURIComponent(debouncedSearch)}` : ""}`,
    fetcher,
    { dedupingInterval: 5000, keepPreviousData: true }
  );
  const projects: Project[] = projectsData?.projects ?? [];

  const filteredProjects = useMemo(() => {
    if (ownershipFilter === "mine") {
      return projects.filter((p) => !p.role || p.role === "owner");
    }
    if (ownershipFilter === "shared") {
      return projects.filter(
        (p) => (p.memberCount ?? 1) > 1 || (p.role && p.role !== "owner")
      );
    }
    return projects;
  }, [ownershipFilter, projects]);

  const getChatKey = useCallback(
    (pageIndex: number, prev: { chats: Chat[]; hasMore: boolean } | null) => {
      if (prev && (prev.hasMore === false || !Array.isArray(prev.chats))) {
        return null;
      }
      const params = new URLSearchParams();
      params.set("limit", "20");
      params.set("includeArchived", String(includeArchived));
      if (selectedProjectFilter !== "all") {
        if (selectedProjectFilter === "none") {
          params.set("projectId", "null");
        } else {
          params.set("projectId", selectedProjectFilter);
        }
      }
      if (debouncedSearch) {
        params.set("search", debouncedSearch);
      }
      if (debouncedTag) {
        params.set("tag", debouncedTag);
      }
      if (prev && pageIndex > 0) {
        const last = prev.chats?.at(-1);
        if (!last) {
          return null;
        }
        params.set("ending_before", last.id);
      }
      return `/api/history?${params.toString()}`;
    },
    [includeArchived, debouncedSearch, selectedProjectFilter, debouncedTag]
  );

  const {
    data: chatPages,
    size,
    setSize,
    mutate: mutateChats,
    isLoading: chatsLoading,
    error: chatsError,
  } = useSWRInfinite<{ chats: Chat[]; hasMore: boolean }>(getChatKey, fetcher);
  const resetHistoryPage = useCallback(() => {
    setSize(1);
  }, [setSize]);
  useChatHistoryReset(resetHistoryPage);

  const chats: Chat[] = useMemo(
    () =>
      chatPages?.flatMap((p) => (Array.isArray(p?.chats) ? p.chats : [])) ?? [],
    [chatPages]
  );
  const hasMore = chatPages?.at(-1)?.hasMore ?? false;

  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects]
  );

  const handleQuickCreatePage = async () => {
    setCreatingPage(true);
    try {
      const targetProjectId =
        selectedProjectFilter !== "all" && selectedProjectFilter !== "none"
          ? selectedProjectFilter
          : undefined;
      const res = await fetch("/api/pages", {
        body: JSON.stringify(
          targetProjectId ? { projectId: targetProjectId } : {}
        ),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(
          extractApiErrorMessage(body) || "Impossible de créer la page."
        );
        return;
      }
      router.push(`/pages/${body.page.id}`);
    } finally {
      setCreatingPage(false);
    }
  };

  const handleCreateProject = async () => {
    if (!newName.trim()) {
      toast.error("Nom requis");
      return;
    }
    const res = await fetch("/api/projects", {
      body: JSON.stringify({
        color: newColor,
        customInstructions: newInstructions.trim() || undefined,
        defaultModel: newDefaultModel.trim() || undefined,
        description: newDesc.trim(),
        icon: newIcon,
        name: newName.trim(),
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(extractApiErrorMessage(data) || "Erreur création");
      return;
    }
    toast.success("Projet créé");
    setCreateOpen(false);
    setNewName("");
    setNewDesc("");
    setNewInstructions("");
    setNewDefaultModel("");
    mutateProjects();
  };

  const handleUpdateProject = async () => {
    if (!editingProject) {
      return;
    }
    const res = await fetch(`/api/projects/${editingProject.id}`, {
      body: JSON.stringify({
        color: newColor,
        customInstructions: newInstructions.trim() || null,
        defaultModel: newDefaultModel.trim() || null,
        description: newDesc.trim(),
        icon: newIcon,
        name: newName.trim(),
      }),
      headers: { "Content-Type": "application/json" },
      method: "PATCH",
    });
    if (!res.ok) {
      const d = await res.json();
      toast.error(extractApiErrorMessage(d) || "Erreur");
      return;
    }
    toast.success("Projet mis à jour");
    setEditingProject(null);
    mutateProjects();
  };

  const handleDeleteProject = async () => {
    if (!deleteProjectId) {
      return;
    }
    const res = await fetch(
      `/api/projects/${deleteProjectId}?deleteChats=${deleteWithChats}`,
      { method: "DELETE" }
    );
    if (!res.ok) {
      toast.error("Erreur suppression");
      return;
    }
    toast.success(
      deleteWithChats ? "Projet et discussions supprimés" : "Projet supprimé"
    );
    setDeleteProjectId(null);
    setDeleteWithChats(false);
    mutateProjects();
    await revalidateChatHistories();
  };

  const handleBulkAction = async (
    action:
      | "move"
      | "archive"
      | "unarchive"
      | "pin"
      | "unpin"
      | "tag"
      | "delete",
    extra?: string[] | string | null
  ) => {
    if (selectedChatIds.size === 0) {
      return;
    }
    const chatIds = Array.from(selectedChatIds);
    const body: {
      action: string;
      chatIds: string[];
      projectId?: string | null;
      tags?: string[];
    } = { action, chatIds };
    if (action === "move") {
      body.projectId = typeof extra === "string" ? extra : null;
    }
    if (action === "tag") {
      body.tags = Array.isArray(extra) ? extra : [];
    }
    const res = await fetch("/api/history/bulk", {
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    if (!res.ok) {
      const d = await res.json();
      toast.error(extractApiErrorMessage(d) || "Erreur lors de la mise à jour");
      return;
    }
    toast.success(`${chatIds.length} discussion(s) mise(s) à jour`);
    setSelectedChatIds(new Set());
    mutateChats();
    mutateProjects();
    await revalidateChatHistories();
  };

  const handleSingleAction = useCallback(
    async (chatId: string, patch: Record<string, unknown>) => {
      try {
        const res = await fetch(`/api/chats/${chatId}`, {
          body: JSON.stringify(patch),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        });
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          toast.error(extractApiErrorMessage(d) || "Erreur");
          return;
        }
        toast.success("Mis à jour");
        mutateChats();
        mutateProjects();
        await revalidateChatHistories();
      } catch {
        toast.error("Impossible de mettre à jour la discussion. Réessayez.");
      }
    },
    [mutateChats, mutateProjects]
  );

  const handleTagSelected = async () => {
    const tags = bulkTagInput
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 10);
    await handleBulkAction("tag", tags);
    setShowBulkTagDialog(false);
    setBulkTagInput("");
  };

  const selectedRows = useMemo(() => {
    const s = new Set<string>();
    selectedChatIds.forEach((id) => s.add(id));
    return s;
  }, [selectedChatIds]);

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-background">
      {/* En-tête unifié Projets & Pages */}
      <div className="border-b border-border/40 px-6 py-6 sm:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-start gap-3">
            <PageBackButton />
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary shadow-xs">
                  <FolderKanbanIcon className="size-5" />
                </span>
                <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
                  Projets &amp; Pages
                </h1>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                Regroupez vos Pages Markdown, discussions et fichiers par thème,
                partagez vos espaces et collaborez en équipe.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              className="gap-1.5"
              onClick={() => setJoinOpen(true)}
              size="sm"
              variant="outline"
            >
              <UsersIcon className="size-4" /> Rejoindre
            </Button>
            <Button
              className="gap-1.5"
              disabled={creatingPage}
              onClick={() => void handleQuickCreatePage()}
              size="sm"
              variant="outline"
            >
              <FileTextIcon className="size-4" /> Nouvelle page
            </Button>
            <Button
              className="gap-1.5 shadow-xs"
              onClick={() => {
                setNewName("");
                setNewDesc("");
                setNewIcon("folder");
                setNewColor("#6366f1");
                setCreateOpen(true);
              }}
              size="sm"
            >
              <PlusIcon className="size-4" /> Nouveau projet
            </Button>
            {activeTab === "projects" ? (
              <div className="flex rounded-md border">
                <Button
                  aria-label="Vue grille"
                  aria-pressed={viewMode === "grid"}
                  className="h-8 w-8 rounded-r-none"
                  onClick={() => setViewMode("grid")}
                  size="icon"
                  variant={viewMode === "grid" ? "secondary" : "ghost"}
                >
                  <LayoutGridIcon className="size-4" />
                </Button>
                <Button
                  aria-label="Vue liste"
                  aria-pressed={viewMode === "list"}
                  className="h-8 w-8 rounded-l-none"
                  onClick={() => setViewMode("list")}
                  size="icon"
                  variant={viewMode === "list" ? "secondary" : "ghost"}
                >
                  <ListIcon className="size-4" />
                </Button>
              </div>
            ) : null}
          </div>
        </div>

        {/* Onglets unifiés : Projets / Pages / Discussions */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist">
            {(
              [
                {
                  icon: FolderKanbanIcon,
                  id: "projects" as const,
                  label: `Projets (${projects.length})`,
                },
                {
                  icon: FileTextIcon,
                  id: "pages" as const,
                  label: "Pages",
                },
                {
                  icon: MessageSquareIcon,
                  id: "chats" as const,
                  label: "Discussions",
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  aria-selected={activeTab === tab.id}
                  className="chip"
                  data-active={activeTab === tab.id ? "true" : "false"}
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  role="tab"
                  type="button"
                >
                  <Icon className="size-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {activeTab === "projects" ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label="Rechercher un projet"
                  className="h-8 w-[190px] pl-8 text-xs"
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Rechercher un projet…"
                  value={search}
                />
              </div>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: "all", label: "Tous" },
                    { id: "mine", label: "Mes projets" },
                    { id: "shared", label: "Partagés" },
                  ] as const
                ).map((item) => (
                  <button
                    className="chip"
                    data-active={ownershipFilter === item.id ? "true" : "false"}
                    key={item.id}
                    onClick={() => setOwnershipFilter(item.id)}
                    type="button"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {activeTab === "chats" ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label="Rechercher une discussion"
                  className="h-8 w-[190px] pl-8 text-xs"
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Rechercher…"
                  value={search}
                />
              </div>
              <Input
                aria-label="Filtrer les discussions par tag"
                className="h-8 w-[110px] text-xs"
                onChange={(e) => setTagFilter(e.target.value)}
                placeholder="Tag…"
                value={tagFilter}
              />
              <Select
                onValueChange={setSelectedProjectFilter}
                value={selectedProjectFilter}
              >
                <SelectTrigger
                  aria-label="Filtrer par projet"
                  className="h-8 w-[180px] text-xs"
                >
                  <SelectValue placeholder="Filtrer projet" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tous les projets</SelectItem>
                  <SelectItem value="none">Hors projet</SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      <div className="flex items-center gap-2">
                        <ProjectIcon
                          className="size-3.5 shrink-0"
                          name={p.icon}
                          style={{ color: p.color }}
                        />
                        <span>{p.name}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>
      </div>

      {/* Contenu principal par onglet */}
      <div className="flex flex-1 flex-col gap-6 p-6 sm:p-8">
        {activeTab === "projects" ? (
          isProjectsLoading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div
                  className="flex h-28 animate-pulse flex-col justify-between rounded-xl border bg-card p-4"
                  key={i}
                >
                  <div className="flex items-center gap-3">
                    <div className="size-9 rounded-lg bg-muted" />
                    <div className="flex flex-1 flex-col gap-1.5">
                      <div className="h-4 w-28 rounded bg-muted" />
                      <div className="h-3 w-40 rounded bg-muted/60" />
                    </div>
                  </div>
                  <div className="h-4 w-20 rounded bg-muted/40" />
                </div>
              ))}
            </div>
          ) : projectsError ? (
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-8 text-center">
              <p className="mb-3 text-sm font-medium text-destructive">
                Impossible de charger les projets.
              </p>
              <Button
                onClick={() => mutateProjects()}
                size="sm"
                variant="outline"
              >
                Réessayer
              </Button>
            </div>
          ) : (
            <ProjectsGridView
              availableModels={availableModels}
              onCreateClick={() => setCreateOpen(true)}
              onDeleteClick={(id) => setDeleteProjectId(id)}
              onEditClick={(p) => {
                setEditingProject(p);
                setNewName(p.name);
                setNewDesc(p.description);
                setNewIcon(p.icon || "folder");
                setNewColor(p.color);
                setNewInstructions(p.customInstructions || "");
                setNewDefaultModel(p.defaultModel || "");
              }}
              onShareClick={(p) => setSharingProject(p)}
              onToggleArchive={async (p) => {
                await fetch(`/api/projects/${p.id}`, {
                  body: JSON.stringify({ isArchived: !p.isArchived }),
                  headers: { "Content-Type": "application/json" },
                  method: "PATCH",
                });
                mutateProjects();
              }}
              projects={filteredProjects}
              viewMode={viewMode}
            />
          )
        ) : null}

        {activeTab === "pages" ? (
          <PagesList
            autoCreate={autoCreatePage}
            embedded
            initialProjectFilter={selectedProjectFilter}
            initialQuery={search}
            onAutoCreateHandled={() => setAutoCreatePage(false)}
          />
        ) : null}

        {activeTab === "chats" ? (
          <>
            <BulkActionBar
              onBulkAction={handleBulkAction}
              onClearSelection={() => setSelectedChatIds(new Set())}
              onOpenBulkTagDialog={() => setShowBulkTagDialog(true)}
              projects={projects}
              selectedCount={selectedChatIds.size}
            />
            <ProjectsChatsDataGrid
              chats={chats}
              chatsError={chatsError}
              chatsLoading={chatsLoading}
              hasMore={hasMore}
              mutateChats={mutateChats}
              onOpenBulkTagForChat={(chatId) => {
                setSelectedChatIds(new Set([chatId]));
                setShowBulkTagDialog(true);
              }}
              onSelectedChatIdsChange={(ids) =>
                setSelectedChatIds(new Set(ids))
              }
              onSingleAction={handleSingleAction}
              projectMap={projectMap}
              resolvedTheme={resolvedTheme}
              selectedChatIds={selectedRows}
              setSize={setSize}
              size={size}
            />
          </>
        ) : null}

        {/* Modales */}
        <CreateProjectDialog
          availableModels={availableModels}
          color={newColor}
          defaultModel={newDefaultModel}
          desc={newDesc}
          icon={newIcon}
          instructions={newInstructions}
          modelsData={modelsData}
          name={newName}
          onCreate={handleCreateProject}
          onOpenChange={setCreateOpen}
          open={createOpen}
          setColor={setNewColor}
          setDefaultModel={setNewDefaultModel}
          setDesc={setNewDesc}
          setIcon={setNewIcon}
          setInstructions={setNewInstructions}
          setName={setNewName}
        />

        <EditProjectDialog
          availableModels={availableModels}
          color={newColor}
          defaultModel={newDefaultModel}
          desc={newDesc}
          icon={newIcon}
          instructions={newInstructions}
          modelsData={modelsData}
          name={newName}
          onOpenChange={(o) => !o && setEditingProject(null)}
          onUpdate={handleUpdateProject}
          project={editingProject}
          setColor={setNewColor}
          setDefaultModel={setNewDefaultModel}
          setDesc={setNewDesc}
          setIcon={setNewIcon}
          setInstructions={setNewInstructions}
          setName={setNewName}
        />

        <DeleteProjectDialog
          chatCount={
            projects.find((p) => p.id === deleteProjectId)?.chatCount ?? 0
          }
          deleteWithChats={deleteWithChats}
          onDelete={handleDeleteProject}
          onOpenChange={(o) => !o && setDeleteProjectId(null)}
          open={Boolean(deleteProjectId)}
          setDeleteWithChats={setDeleteWithChats}
        />

        <BulkTagDialog
          onApply={handleTagSelected}
          onOpenChange={setShowBulkTagDialog}
          open={showBulkTagDialog}
          setTagInput={setBulkTagInput}
          tagInput={bulkTagInput}
        />

        <JoinProjectDialog
          onJoined={() => {
            mutateProjects();
          }}
          onOpenChange={setJoinOpen}
          open={joinOpen}
        />

        {sharingProject ? (
          <ProjectShareDialog
            onChanged={() => {
              mutateProjects();
            }}
            onLeftProject={() => {
              mutateProjects();
            }}
            onOpenChange={(open) => {
              if (!open) {
                setSharingProject(null);
              }
            }}
            open={Boolean(sharingProject)}
            projectId={sharingProject.id}
            projectName={sharingProject.name}
            role={sharingProject.role ?? "owner"}
          />
        ) : null}
      </div>
    </div>
  );
}
