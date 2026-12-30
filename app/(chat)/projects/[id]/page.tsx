"use client";

import {
  DownloadIcon,
  FilesIcon,
  FileTextIcon,
  LightbulbIcon,
  Loader2Icon,
  MessageSquareIcon,
  PinIcon,
  SparklesIcon,
  Trash2Icon,
  UploadIcon,
  UsersIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import useSWR, { mutate as globalMutate } from "swr";
import { ModelSelectorCompact } from "@/components/chat/model-selector-compact";
import { ProjectIcon } from "@/components/chat/project-icon";
import { ProjectPages } from "@/components/pages/project-pages";
import { ProjectShareDialog } from "@/components/projects/project-share-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { extractApiErrorMessage } from "@/lib/api/client-error";
import {
  canAddChatToProject,
  canDeleteProjectFile,
  canEditProjectPages,
  canManageProjectSettings,
  canUploadProjectFile,
  PROJECT_ROLE_LABELS,
  type ProjectRole,
} from "@/lib/projects/permissions";
import { fetcher } from "@/lib/utils";

type ProjectDetail = {
  color: string | null;
  createdAt: string;
  customInstructions: string | null;
  defaultModel: string | null;
  description: string | null;
  icon: string | null;
  id: string;
  isArchived: boolean;
  name: string;
  role?: ProjectRole;
};

type ProjectChat = {
  createdAt: string;
  id: string;
  isArchived: boolean;
  pinned: boolean;
  projectId: string | null;
  tags: string[];
  title: string;
  userId: string;
  visibility: string;
};

type ProjectFile = {
  contentType: string;
  createdAt: string;
  extractionStatus: string;
  fileName: string;
  fileSize: number | null;
  id: string;
  storageUrl: string;
  uploadedBy: string;
};

type ProjectMemberRow = {
  displayName: string;
  id: string;
  joinedAt: string;
  role: ProjectRole;
  userId: string;
  username: string | null;
};

function formatBytes(bytes: number | null): string {
  if (!bytes) {
    return "";
  }
  if (bytes < 1024) {
    return `${bytes} o`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} Ko`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

export default function ProjectDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;
  const { data, mutate, isLoading, error } = useSWR(
    id ? `/api/projects/${id}` : null,
    fetcher
  );
  const project: ProjectDetail | undefined = data?.project;
  const chats: ProjectChat[] = data?.recentChats ?? [];
  const files: ProjectFile[] = data?.files ?? [];
  const members: ProjectMemberRow[] = data?.members ?? [];
  const pageCount: number = data?.pageCount ?? 0;
  const role: ProjectRole = project?.role ?? "owner";
  const isOwner = canManageProjectSettings(role);
  const canContributeChats = canAddChatToProject(role);
  const canContributeFiles = canUploadProjectFile(role);
  const canContributePages = canEditProjectPages(role);

  const { data: filesData, mutate: mutateFiles } = useSWR(
    id ? `/api/projects/${id}/files` : null,
    fetcher
  );
  const projectFiles: ProjectFile[] = filesData?.files ?? files;

  const { data: modelsData } = useSWR<{
    models: { id: string; name: string }[];
  }>("/api/models", fetcher);
  const availableModels = modelsData?.models || [];

  const [editOpen, setEditOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [customInstructions, setCustomInstructions] = useState("");
  const [defaultModel, setDefaultModel] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refreshSidebar = useCallback(() => {
    globalMutate(
      (key) => typeof key === "string" && key.includes("/api/projects")
    );
  }, []);

  if (isLoading) {
    return (
      <div className="mx-auto flex w-full max-w-[900px] flex-col gap-6 p-6">
        <div className="h-6 w-36 animate-pulse rounded-md bg-muted/60" />
        <div className="h-36 animate-pulse rounded-xl border bg-muted/30 p-6" />
        <div className="h-64 animate-pulse rounded-xl border bg-muted/20 p-6" />
      </div>
    );
  }

  if (error || (data && !project)) {
    return (
      <div className="mx-auto flex w-full max-w-[900px] flex-col items-center justify-center gap-4 p-6 py-16 text-center">
        <p className="text-sm text-muted-foreground">
          {error
            ? "Erreur lors du chargement du projet."
            : "Projet introuvable."}
        </p>
        <div className="flex gap-2">
          {error && (
            <Button onClick={() => mutate()} size="sm" variant="outline">
              Réessayer
            </Button>
          )}
          <Button asChild size="sm" variant="secondary">
            <Link href="/projects">Retour aux Projets &amp; Pages</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (!project) {
    return null;
  }

  const openEdit = () => {
    setName(project.name);
    setDescription(project.description || "");
    setCustomInstructions(project.customInstructions || "");
    setDefaultModel(project.defaultModel || "");
    setEditOpen(true);
  };

  const handleSave = async () => {
    const res = await fetch(`/api/projects/${id}`, {
      body: JSON.stringify({
        customInstructions: customInstructions.trim() || null,
        defaultModel: defaultModel.trim() || null,
        description: description.trim(),
        name: name.trim(),
      }),
      headers: { "Content-Type": "application/json" },
      method: "PATCH",
    });
    if (!res.ok) {
      toast.error(extractApiErrorMessage(await res.json()) || "Erreur");
      return;
    }
    toast.success("Projet mis à jour");
    setEditOpen(false);
    mutate();
    refreshSidebar();
  };

  const handleNewChatInProject = () => {
    const newId = crypto.randomUUID();
    router.push(`/chat/${newId}?projectId=${id}`);
  };

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) {
      return;
    }
    setIsUploading(true);
    try {
      for (const file of Array.from(fileList)) {
        const formData = new FormData();
        formData.append("file", file);
        const res = await fetch(`/api/projects/${id}/files`, {
          body: formData,
          method: "POST",
        });
        if (!res.ok) {
          const payload = await res.json().catch(() => ({}));
          toast.error(
            extractApiErrorMessage(payload) ||
              `Échec de l'envoi de ${file.name}`
          );
        }
      }
      toast.success("Fichier(s) ajouté(s) au projet");
      mutateFiles();
      mutate();
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleDeleteFile = async (fileId: string) => {
    const res = await fetch(
      `/api/projects/${id}/files?fileId=${encodeURIComponent(fileId)}`,
      { method: "DELETE" }
    );
    if (!res.ok) {
      toast.error("Suppression impossible");
      return;
    }
    mutateFiles();
    mutate();
  };

  return (
    <div className="mx-auto flex w-full max-w-[900px] flex-col gap-6 p-6">
      <Link
        className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        href="/projects"
      >
        ← Retour aux Projets &amp; Pages
      </Link>

      <div
        className="rounded-xl border p-6"
        style={{ borderLeft: `6px solid ${project.color ?? "#6366f1"}` }}
      >
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div className="flex gap-4">
            <div
              className="flex size-12 shrink-0 items-center justify-center rounded-xl"
              style={{ background: `${project.color ?? "#6366f1"}15` }}
            >
              <ProjectIcon
                className="size-6"
                name={project.icon ?? "folder"}
                style={{ color: project.color ?? "#6366f1" }}
              />
            </div>
            <div>
              <h1 className="text-2xl font-bold">{project.name}</h1>
              <p className="text-sm text-muted-foreground">
                {project.description || "—"}
              </p>
              <div className="mt-2 rounded-lg border border-border/60 bg-muted/40 p-2.5 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                  <LightbulbIcon className="size-3 shrink-0 text-warning" />{" "}
                  Instructions &amp; contexte IA du projet :
                </span>
                {project.customInstructions ? (
                  <p className="mt-1 whitespace-pre-wrap text-muted-foreground">
                    {project.customInstructions}
                  </p>
                ) : (
                  <p className="mt-1 text-muted-foreground">
                    Aucune consigne texte spécifique.
                  </p>
                )}
                <p className="mt-1.5 text-[11px] text-muted-foreground">
                  Les <strong>Pages</strong> ({pageCount}) et{" "}
                  <strong>Fichiers</strong> ({projectFiles.length}) de ce projet
                  sont automatiquement intégrés au contexte IA de toutes ses
                  discussions et pages.
                </p>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Badge variant="secondary">{chats.length} discussions</Badge>
                <Badge className="gap-1" variant="secondary">
                  <FileTextIcon className="size-3" /> {pageCount} pages
                </Badge>
                <Badge className="gap-1" variant="outline">
                  <UsersIcon className="size-3" /> {members.length + 1} membre
                  {members.length > 0 ? "s" : ""}
                </Badge>
                {isOwner ? null : (
                  <Badge className="gap-1" variant="outline">
                    Rôle : {PROJECT_ROLE_LABELS[role]}
                  </Badge>
                )}
                {project.defaultModel && (
                  <Badge
                    className="gap-1 border-primary/20 bg-primary/10 font-normal text-primary"
                    variant="secondary"
                  >
                    <SparklesIcon className="size-3 text-warning" />
                    Modèle IA :{" "}
                    {availableModels.find((m) => m.id === project.defaultModel)
                      ?.name || project.defaultModel}
                  </Badge>
                )}
                <Badge variant="outline">
                  {project.isArchived ? "Archivé" : "Actif"}
                </Badge>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              onClick={() => setShareOpen(true)}
              size="sm"
              variant="outline"
            >
              <UsersIcon className="mr-1.5 size-4" />
              {isOwner ? "Partager" : "Membres"}
            </Button>
            {isOwner && (
              <Button onClick={openEdit} size="sm" variant="outline">
                Modifier
              </Button>
            )}
            {canContributeChats ? (
              <Button onClick={handleNewChatInProject} size="sm">
                <MessageSquareIcon className="mr-1 size-4" /> Nouvelle
                discussion
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Pages thématiques du projet (intégrées aux instructions IA) */}
      <ProjectPages
        canContribute={canContributePages}
        onChanged={() => {
          mutate();
          refreshSidebar();
        }}
        projectId={id}
      />

      {/* Conversations de l'espace (tous membres) */}
      <div className="overflow-hidden rounded-xl border">
        <div className="flex items-center justify-between border-b bg-muted/20 px-4 py-3">
          <h2 className="text-sm font-semibold">Discussions du projet</h2>
          <Button onClick={() => mutate()} size="sm" variant="ghost">
            Actualiser
          </Button>
        </div>
        {chats.length === 0 ? (
          <div className="p-10 text-center">
            <p className="mb-4 text-sm text-muted-foreground">
              Aucune discussion dans ce projet.
            </p>
            {canContributeChats ? (
              <Button onClick={handleNewChatInProject}>
                Créer une discussion
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="divide-y">
            {chats.map((c) => (
              <Link
                className="flex items-center justify-between p-4 hover:bg-muted/50"
                href={`/chat/${c.id}`}
                key={c.id}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 truncate text-sm font-medium">
                    {c.pinned && (
                      <PinIcon className="size-3.5 shrink-0 fill-warning text-warning" />
                    )}
                    {c.title}
                  </div>
                  <div className="mt-1 flex gap-2 text-xs text-muted-foreground">
                    <span>
                      {new Date(c.createdAt).toLocaleDateString("fr-FR")}
                    </span>
                    {c.tags?.map((t: string) => (
                      <Badge
                        className="px-1 py-0 text-[10px]"
                        key={t}
                        variant="secondary"
                      >
                        {t}
                      </Badge>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  {c.isArchived && <Badge variant="outline">Archivé</Badge>}
                  <span>{c.visibility}</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Fichiers du projet — injectés automatiquement comme contexte */}
      <div className="overflow-hidden rounded-xl border">
        <div className="flex items-center justify-between gap-2 border-b bg-muted/20 px-4 py-3">
          <h2 className="inline-flex items-center gap-2 text-sm font-semibold">
            <FilesIcon className="size-4" /> Fichiers du projet
          </h2>
          {canContributeFiles ? (
            <div>
              <input
                className="hidden"
                multiple
                onChange={(e) => handleUploadFiles(e.target.files)}
                ref={fileInputRef}
                type="file"
              />
              <Button
                disabled={isUploading}
                onClick={() => fileInputRef.current?.click()}
                size="sm"
                variant="outline"
              >
                {isUploading ? (
                  <Loader2Icon className="mr-1 size-4 animate-spin" />
                ) : (
                  <UploadIcon className="mr-1 size-4" />
                )}
                Ajouter des fichiers
              </Button>
            </div>
          ) : null}
        </div>
        <p className="px-4 pt-3 text-xs text-muted-foreground">
          Ces fichiers sont partagés avec tous les membres du projet et servent
          de contexte aux conversations. Le texte des documents (PDF, DOCX,
          CSV…) est extrait automatiquement.
        </p>
        {projectFiles.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            Aucun fichier dans ce projet.
          </div>
        ) : (
          <div className="divide-y">
            {projectFiles.map((file) => (
              <div
                className="flex items-center justify-between gap-3 px-4 py-2.5"
                key={file.id}
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">
                    {file.fileName}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {file.contentType}
                    {file.fileSize ? ` · ${formatBytes(file.fileSize)}` : ""}
                    {file.extractionStatus === "ready"
                      ? " · texte extrait"
                      : file.extractionStatus === "failed"
                        ? " · extraction échouée"
                        : file.extractionStatus === "pending"
                          ? " · traitement…"
                          : ""}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    asChild
                    className="h-7 w-7"
                    size="icon"
                    variant="ghost"
                  >
                    <a
                      download
                      href={file.storageUrl}
                      rel="noreferrer"
                      target="_blank"
                      title="Télécharger"
                    >
                      <DownloadIcon className="size-3.5" />
                    </a>
                  </Button>
                  {canDeleteProjectFile({
                    fileUploadedBy: file.uploadedBy,
                    role,
                    userId: data?.currentUserId ?? "",
                  }) ? (
                    <Button
                      className="h-7 w-7 text-destructive"
                      onClick={() => handleDeleteFile(file.id)}
                      size="icon"
                      title="Supprimer"
                      variant="ghost"
                    >
                      <Trash2Icon className="size-3.5" />
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Aperçu Équipe & Partage */}
      <div className="overflow-hidden rounded-xl border">
        <div className="flex items-center justify-between border-b bg-muted/20 px-4 py-3">
          <h2 className="inline-flex items-center gap-2 text-sm font-semibold">
            <UsersIcon className="size-4" /> Partage &amp; collaborateurs (
            {members.length + 1})
          </h2>
          <Button
            onClick={() => setShareOpen(true)}
            size="sm"
            variant="outline"
          >
            {isOwner ? "Gérer le partage" : "Voir l'équipe / Quitter"}
          </Button>
        </div>
        <div className="divide-y">
          {data?.owner ? (
            <div className="flex items-center justify-between px-4 py-2.5 text-sm">
              <span className="truncate font-medium">
                {data.owner.displayName}
              </span>
              <Badge variant="secondary">Propriétaire</Badge>
            </div>
          ) : null}
          {members.length === 0 ? (
            <p className="px-4 py-3 text-xs text-muted-foreground">
              Ce projet n&apos;est pas encore partagé. Cliquez sur « Gérer le
              partage » pour inviter des collaborateurs.
            </p>
          ) : (
            members.map((m) => (
              <div
                className="flex items-center justify-between px-4 py-2.5 text-sm"
                key={m.userId}
              >
                <span className="truncate">{m.displayName}</span>
                <Badge variant="outline">{PROJECT_ROLE_LABELS[m.role]}</Badge>
              </div>
            ))
          )}
        </div>
      </div>

      <ProjectShareDialog
        onChanged={() => {
          mutate();
          refreshSidebar();
        }}
        onLeftProject={() => {
          refreshSidebar();
          router.push("/projects");
        }}
        onOpenChange={setShareOpen}
        open={shareOpen}
        projectId={id}
        projectName={project.name}
        role={role}
      />

      {/* Édition (propriétaire) */}
      <Dialog onOpenChange={setEditOpen} open={editOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Modifier le projet</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label>Nom</Label>
              <Input onChange={(e) => setName(e.target.value)} value={name} />
            </div>
            <div className="grid gap-2">
              <Label>Description</Label>
              <Input
                onChange={(e) => setDescription(e.target.value)}
                value={description}
              />
            </div>
            <div className="grid gap-2">
              <Label>Instructions personnalisées</Label>
              <textarea
                className="w-full rounded-md border border-input bg-background p-2 text-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                onChange={(e) => setCustomInstructions(e.target.value)}
                placeholder="Instructions pour les discussions et pages de ce projet…"
                rows={3}
                value={customInstructions}
              />
              <span className="text-[11px] text-muted-foreground">
                Les Pages rattachées au projet sont automatiquement jointes à
                ces instructions dans le contexte IA.
              </span>
            </div>
            <div className="grid gap-2">
              <Label>Modèle d&apos;IA par défaut</Label>
              <ModelSelectorCompact
                allowEmpty
                fallbackModels={availableModels as never}
                modal
                models={
                  availableModels.length > 0
                    ? (availableModels as never)
                    : undefined
                }
                onModelChange={setDefaultModel}
                selectedModelId={defaultModel}
                variant="block"
              />
              <span className="text-[11px] text-muted-foreground">
                Modèle sélectionné par défaut pour les nouvelles discussions de
                ce projet.
              </span>
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => setEditOpen(false)} variant="outline">
              Annuler
            </Button>
            <Button onClick={handleSave}>Enregistrer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
