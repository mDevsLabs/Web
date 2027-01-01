"use client";

import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  Edit2Icon,
  FileTextIcon,
  FolderIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SparklesIcon,
  Trash2Icon,
  UsersIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { ProjectIcon } from "@/components/chat/project-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  PROJECT_ROLE_LABELS,
  type ProjectRole,
} from "@/lib/projects/permissions";

export type ProjectViewItem = {
  chatCount?: number;
  color: string;
  customInstructions?: string | null;
  defaultModel?: string | null;
  description: string;
  icon: string;
  id: string;
  isArchived: boolean;
  memberCount?: number;
  name: string;
  pageCount?: number;
  role?: ProjectRole;
};

type ProjectsGridViewProps = {
  availableModels: Array<{ id: string; name?: string }>;
  onCreateClick: () => void;
  onDeleteClick: (id: string) => void;
  onEditClick: (p: ProjectViewItem) => void;
  onShareClick?: (p: ProjectViewItem) => void;
  onToggleArchive: (p: ProjectViewItem) => void;
  projects: ProjectViewItem[];
  viewMode: "grid" | "list";
};

export function ProjectsGridView({
  projects,
  viewMode,
  availableModels,
  onCreateClick,
  onEditClick,
  onDeleteClick,
  onShareClick,
  onToggleArchive,
}: ProjectsGridViewProps) {
  if (projects.length === 0) {
    return (
      <div className="rounded-xl border border-dashed p-10 text-center">
        <FolderIcon className="mx-auto mb-3 size-8 text-muted-foreground" />
        <h3 className="font-semibold">Aucun projet</h3>
        <p className="mb-4 text-sm text-muted-foreground">
          Créez un espace pour regrouper vos Pages, discussions et fichiers sur
          un même thème.
        </p>
        <Button onClick={onCreateClick}>
          <PlusIcon className="mr-2 size-4" /> Créer un projet
        </Button>
      </div>
    );
  }

  if (viewMode === "grid") {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {projects.map((p) => {
          const isOwner = !p.role || p.role === "owner";
          const memberCount = p.memberCount ?? 1;
          return (
            <div
              className="group relative rounded-2xl border border-border/60 bg-card p-5 shadow-xs transition hover:border-border hover:shadow-sm"
              key={p.id}
              style={{ borderLeft: `4px solid ${p.color}` }}
            >
              <Link className="absolute inset-0" href={`/projects/${p.id}`} />
              <div className="relative z-10 flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className="flex size-9 shrink-0 items-center justify-center rounded-lg"
                    style={{ background: `${p.color}15` }}
                  >
                    <ProjectIcon
                      className="size-5"
                      name={p.icon}
                      style={{ color: p.color }}
                    />
                  </div>
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold">{p.name}</h3>
                    <p className="truncate text-xs text-muted-foreground">
                      {p.description || "—"}
                    </p>
                  </div>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      aria-label={`Actions pour ${p.name}`}
                      className="relative z-20 h-7 w-7 shrink-0"
                      onClick={(e) => e.preventDefault()}
                      size="icon"
                      variant="ghost"
                    >
                      <MoreHorizontalIcon className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {onShareClick ? (
                      <DropdownMenuItem onClick={() => onShareClick(p)}>
                        <UsersIcon className="mr-2 size-3.5" />
                        {isOwner ? "Partager & membres" : "Membres & accès"}
                      </DropdownMenuItem>
                    ) : null}
                    {isOwner ? (
                      <>
                        <DropdownMenuItem onClick={() => onEditClick(p)}>
                          <Edit2Icon className="mr-2 size-3.5" /> Modifier
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onToggleArchive(p)}>
                          {p.isArchived ? (
                            <ArchiveRestoreIcon className="mr-2 size-3.5" />
                          ) : (
                            <ArchiveIcon className="mr-2 size-3.5" />
                          )}{" "}
                          {p.isArchived ? "Désarchiver" : "Archiver"}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive"
                          onClick={() => onDeleteClick(p.id)}
                        >
                          <Trash2Icon className="mr-2 size-3.5" /> Supprimer
                        </DropdownMenuItem>
                      </>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <div className="relative z-10 mt-3 flex flex-wrap items-center gap-1.5">
                <Badge className="text-xs" variant="secondary">
                  {p.chatCount ?? 0} discussions
                </Badge>
                <Badge className="gap-1 text-xs" variant="secondary">
                  <FileTextIcon className="size-3" />
                  {p.pageCount ?? 0} pages
                </Badge>
                {memberCount > 1 || !isOwner ? (
                  <Badge className="gap-1 text-xs" variant="outline">
                    <UsersIcon className="size-3" />
                    {memberCount}
                    {!isOwner && p.role
                      ? ` · ${PROJECT_ROLE_LABELS[p.role]}`
                      : ""}
                  </Badge>
                ) : null}
                {p.defaultModel && (
                  <Badge
                    className="gap-1 border-primary/20 bg-primary/10 text-[11px] font-normal text-primary"
                    variant="secondary"
                  >
                    <SparklesIcon className="size-3 text-warning" />
                    {availableModels.find((m) => m.id === p.defaultModel)
                      ?.name || p.defaultModel}
                  </Badge>
                )}
                {p.isArchived && (
                  <Badge className="text-xs" variant="outline">
                    Archivé
                  </Badge>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border">
      <div className="divide-y">
        {projects.map((p) => {
          const isOwner = !p.role || p.role === "owner";
          const memberCount = p.memberCount ?? 1;
          return (
            <Link
              className="flex items-center justify-between p-4 hover:bg-muted/50"
              href={`/projects/${p.id}`}
              key={p.id}
            >
              <div className="flex min-w-0 items-center gap-3">
                <div
                  className="flex size-8 shrink-0 items-center justify-center rounded-lg"
                  style={{ background: `${p.color}15` }}
                >
                  <ProjectIcon
                    className="size-4"
                    name={p.icon}
                    style={{ color: p.color }}
                  />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{p.name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {p.description || "—"}
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Badge variant="secondary">{p.chatCount ?? 0} disc.</Badge>
                <Badge variant="secondary">{p.pageCount ?? 0} pages</Badge>
                {memberCount > 1 || !isOwner ? (
                  <Badge className="gap-1" variant="outline">
                    <UsersIcon className="size-3" /> {memberCount}
                  </Badge>
                ) : null}
                <div
                  className="size-3 rounded-full"
                  style={{ background: p.color }}
                />
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
