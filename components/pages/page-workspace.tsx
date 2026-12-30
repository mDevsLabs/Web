"use client";

import {
  DownloadIcon,
  EyeIcon,
  FileTextIcon,
  HistoryIcon,
  PanelRightIcon,
  PencilIcon,
  Trash2Icon,
} from "@mdevs/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { PageBackButton } from "@/components/chat/page-back-button";
import { AssistantPanel } from "@/components/pages/assistant-panel";
import { MarkdownEditor } from "@/components/pages/markdown-editor";
import { PageReading } from "@/components/pages/page-reading";
import { PageShareDialog } from "@/components/pages/share-dialog";
import { useProjects } from "@/hooks/use-projects";
import { segmentMarkdownToSlides } from "@/lib/export/presentation-slides";
import { normalizePageFont } from "@/lib/pages/style";
import { countWords, type SelectionAnchor } from "@/lib/pages/text";
import type {
  PageDetail,
  PageRevisionView,
  PageUpdatedEvent,
} from "@/lib/pages/types";
import { confirmInApp } from "@/lib/ui/app-dialog";
import { cn, fetcher } from "@/lib/utils";

const PANEL_KEY = "mai.pages-assistant-open";

type SaveStatus = "conflict" | "dirty" | "error" | "saved" | "saving";

const STATUS_LABEL: Record<SaveStatus, string> = {
  conflict: "Conflit",
  dirty: "Modifications locales",
  error: "Échec de l'enregistrement",
  saved: "Enregistré",
  saving: "Enregistrement…",
};

async function readError(response: Response): Promise<string> {
  const body = await response.json().catch(() => null);
  if (body && typeof body.message === "string") {
    return body.message;
  }
  return "La requête n'a pas abouti.";
}

export function PageWorkspace({
  initialMode = "edition",
  pageId,
}: {
  initialMode?: "edition" | "lecture";
  pageId: string;
}) {
  const router = useRouter();
  const { data, error, isLoading, mutate } = useSWR<{ page: PageDetail }>(
    `/api/pages/${pageId}`,
    fetcher
  );
  const { projects } = useProjects();
  const { data: preferences } = useSWR<{
    defaultChatModel?: string | null;
    pagesDefaultFont?: string;
  }>("/api/user/preferences", fetcher);
  const page = data?.page;
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [revision, setRevision] = useState(1);
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [selection, setSelection] = useState("");
  const [selectionAnchor, setSelectionAnchor] =
    useState<SelectionAnchor | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [mode, setMode] = useState<"edition" | "lecture">(initialMode);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versions, setVersions] = useState<PageRevisionView[]>([]);
  const [ready, setReady] = useState(false);
  const revisionRef = useRef(1);
  const saved = useRef({ content: "", title: "" });
  const latest = useRef({ content: "", title: "" });
  const saving = useRef(false);
  const savingPromise = useRef<Promise<boolean> | null>(null);
  const queued = useRef(false);
  const debounceTimer = useRef<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const stored = localStorage.getItem(PANEL_KEY);
    if (stored === "0") {
      setPanelOpen(false);
    }
  }, []);

  useEffect(() => {
    if (!page || ready) {
      return;
    }
    setTitle(page.title);
    setContent(page.content);
    setRevision(page.revision);
    revisionRef.current = page.revision;
    saved.current = { content: page.content, title: page.title };
    latest.current = { content: page.content, title: page.title };
    setReady(true);
  }, [page, ready]);

  const save = useCallback(async (): Promise<boolean> => {
    if (!page?.canEdit) {
      return true;
    }
    if (debounceTimer.current !== null) {
      window.clearTimeout(debounceTimer.current);
      debounceTimer.current = null;
    }
    if (saving.current && savingPromise.current) {
      queued.current = true;
      return savingPromise.current;
    }
    const payload = { ...latest.current };
    if (
      payload.content === saved.current.content &&
      payload.title === saved.current.title
    ) {
      setStatus("saved");
      return true;
    }
    saving.current = true;
    setStatus("saving");
    const task = (async (): Promise<boolean> => {
      try {
        const response = await fetch(`/api/pages/${pageId}`, {
          body: JSON.stringify({
            content: payload.content,
            revision: revisionRef.current,
            title: payload.title,
          }),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        });
        if (response.status === 409) {
          setStatus("conflict");
          toast.message("Cette page a été modifiée ailleurs. Rechargement.");
          const fresh = await mutate();
          if (fresh?.page) {
            setTitle(fresh.page.title);
            setContent(fresh.page.content);
            setRevision(fresh.page.revision);
            revisionRef.current = fresh.page.revision;
            saved.current = {
              content: fresh.page.content,
              title: fresh.page.title,
            };
            latest.current = saved.current;
          }
          return false;
        }
        if (!response.ok) {
          setStatus("error");
          toast.error(await readError(response));
          return false;
        }
        const body = await response.json();
        revisionRef.current = body.page.revision;
        setRevision(body.page.revision);
        saved.current = payload;
        setStatus("saved");
        await mutate(
          (current) =>
            current
              ? {
                  page: {
                    ...current.page,
                    content: payload.content,
                    revision: body.page.revision,
                    title: payload.title,
                    wordCount: countWords(payload.content),
                  },
                }
              : current,
          false
        );
        return true;
      } catch {
        setStatus("error");
        toast.error("Impossible d'enregistrer la page pour le moment.");
        return false;
      } finally {
        saving.current = false;
        savingPromise.current = null;
      }
    })();
    savingPromise.current = task;
    const ok = await task;
    if (queued.current) {
      queued.current = false;
      return save();
    }
    return ok;
  }, [mutate, page?.canEdit, pageId]);

  const flushSave = useCallback(async (): Promise<boolean> => {
    if (!page?.canEdit) {
      return true;
    }
    if (debounceTimer.current !== null) {
      window.clearTimeout(debounceTimer.current);
      debounceTimer.current = null;
    }
    let ok = true;
    while (
      saving.current ||
      latest.current.content !== saved.current.content ||
      latest.current.title !== saved.current.title
    ) {
      ok = await save();
      if (!ok) {
        break;
      }
    }
    return ok;
  }, [page?.canEdit, save]);

  useEffect(() => {
    if (!ready || !page?.canEdit) {
      return;
    }
    if (content === saved.current.content && title === saved.current.title) {
      return;
    }
    setStatus("dirty");
    const timer = window.setTimeout(() => {
      debounceTimer.current = null;
      void save();
    }, 1000);
    debounceTimer.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (debounceTimer.current === timer) {
        debounceTimer.current = null;
      }
    };
  }, [content, page?.canEdit, ready, save, title]);

  // BUG-20 : flush au démontage et sur `pagehide` pour ne pas perdre une
  // édition effectuée dans la fenêtre de debounce.
  const canEditRef = useRef(false);
  canEditRef.current = Boolean(page?.canEdit);
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const flushDirty = () => {
      if (!canEditRef.current) return;
      if (
        latest.current.content !== saved.current.content ||
        latest.current.title !== saved.current.title
      ) {
        if (debounceTimer.current) {
          window.clearTimeout(debounceTimer.current);
          debounceTimer.current = null;
        }
        void saveRef.current();
      }
    };
    window.addEventListener("pagehide", flushDirty);
    return () => {
      window.removeEventListener("pagehide", flushDirty);
      flushDirty();
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save]);

  function applyRemote(event: PageUpdatedEvent) {
    latest.current = { content: event.content, title: event.title };
    saved.current = { content: event.content, title: event.title };
    revisionRef.current = event.revision;
    setContent(event.content);
    setTitle(event.title);
    setRevision(event.revision);
    setStatus("saved");
    void mutate(
      (current) =>
        current
          ? {
              page: {
                ...current.page,
                content: event.content,
                revision: event.revision,
                title: event.title,
                wordCount: countWords(event.content),
              },
            }
          : current,
      false
    );
  }

  async function patchMeta(body: Record<string, unknown>) {
    const response = await fetch(`/api/pages/${pageId}`, {
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
      method: "PATCH",
    });
    if (!response.ok) {
      toast.error(await readError(response));
      return;
    }
    await mutate();
  }

  async function openVersions() {
    const response = await fetch(`/api/pages/${pageId}/revisions`);
    if (!response.ok) {
      toast.error(await readError(response));
      return;
    }
    const body = await response.json();
    setVersions(body.revisions ?? []);
    setVersionsOpen(true);
  }

  async function restore(revisionId: string) {
    const response = await fetch(`/api/pages/${pageId}/revisions`, {
      body: JSON.stringify({
        restoreId: revisionId,
        revision: revisionRef.current,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    if (!response.ok) {
      toast.error(await readError(response));
      return;
    }
    const body = await response.json();
    applyRemote(body.page);
    setVersionsOpen(false);
  }

  async function snapshot() {
    const response = await fetch(`/api/pages/${pageId}/revisions`, {
      body: "{}",
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    if (!response.ok) {
      toast.error(await readError(response));
      return;
    }
    toast.success("Version enregistrée");
  }

  async function importMarkdown(file: File) {
    let text: string;
    try {
      text = await file.text();
    } catch {
      toast.error("Le fichier n'a pas pu être lu.");
      return;
    }
    if (content.trim()) {
      const ok = await confirmInApp(
        "Remplacer le contenu actuel ? Une version sera conservée avant."
      );
      if (!ok) {
        return;
      }
      // Le snapshot est la SEULE copie de secours du contenu local : si le
      // serveur le refuse (401, 500, réseau), remplacer l'éditeur ferait perdre
      // la version précédente à la sauvegarde suivante. L'import est donc
      // interrompu avant toute mutation de l'état local.
      try {
        const response = await fetch(`/api/pages/${pageId}`, {
          body: JSON.stringify({
            revision: revisionRef.current,
            snapshot: true,
          }),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        });
        if (!response.ok) {
          toast.error(
            `Import annulé : la version de secours n'a pas pu être enregistrée (${await readError(
              response
            )}).`
          );
          return;
        }
      } catch {
        toast.error(
          "Import annulé : impossible de joindre le serveur pour enregistrer la version de secours."
        );
        return;
      }
    }
    latest.current = { ...latest.current, content: text };
    setContent(text);
  }

  async function remove() {
    const ok = await confirmInApp("Supprimer cette page ?");
    if (!ok) {
      return;
    }
    const response = await fetch(`/api/pages/${pageId}`, { method: "DELETE" });
    if (!response.ok) {
      toast.error(await readError(response));
      return;
    }
    router.push(
      page?.projectId ? `/projects/${page.projectId}` : "/projects?tab=pages"
    );
  }

  function togglePanel() {
    setPanelOpen((current) => {
      const next = !current;
      localStorage.setItem(PANEL_KEY, next ? "1" : "0");
      return next;
    });
  }

  if (error) {
    return (
      <div className="p-8">
        <p className="text-sm text-destructive">Cette page est introuvable.</p>
        <Link
          className="mt-3 inline-block text-sm underline"
          href="/projects?tab=pages"
        >
          Retour aux Projets &amp; Pages
        </Link>
      </div>
    );
  }
  if (isLoading || !page || !ready) {
    return (
      <p className="p-8 text-sm text-muted-foreground">
        Chargement de la page…
      </p>
    );
  }

  const lecture = mode === "lecture" || !page.canEdit;
  const showPanel = panelOpen && page.canEdit && !lecture;

  function basculerMode() {
    const suivant = lecture ? "edition" : "lecture";
    if (suivant === "lecture") {
      void save();
    }
    setMode(suivant);
    // Pas de navigation Next : le document et le brouillon local restent en
    // place, seul le paramètre d'URL rend le mode partageable.
    const url = new URL(window.location.href);
    if (suivant === "lecture") {
      url.searchParams.set("mode", "lecture");
    } else {
      url.searchParams.delete("mode");
    }
    window.history.replaceState(null, "", url);
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b border-border/60 px-3 py-2">
        <PageBackButton />
        <FileTextIcon className="size-4 text-muted-foreground" />
        <input
          aria-label="Titre de la page"
          className="min-w-0 flex-1 rounded-md bg-transparent text-base font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          disabled={!page.canEdit}
          onChange={(event) => {
            const next = event.target.value;
            latest.current = { ...latest.current, title: next };
            setTitle(next);
          }}
          value={title}
        />
        <span className="text-xs text-muted-foreground">
          {countWords(content)} mots · {STATUS_LABEL[status]}
        </span>
        {page.pageRole === "author" ? (
          <select
            aria-label="Projet"
            className="field-input h-8 max-w-44 px-2.5 py-0 text-xs leading-normal"
            onChange={(event) => {
              const value = event.target.value;
              void patchMeta({ projectId: value || null });
            }}
            value={page.projectId ?? ""}
          >
            <option value="">Hors projet</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        ) : page.projectId && page.projectName ? (
          <Link className="chip text-xs" href={`/projects/${page.projectId}`}>
            {page.projectName}
            {page.pageRole === "editor" ? " · Éditeur" : " · Lecture seule"}
          </Link>
        ) : (
          <span className="text-xs text-muted-foreground">
            {page.projectName ?? "Lecture seule"}
          </span>
        )}
        {page.canEdit ? (
          <>
            <button
              aria-pressed={lecture}
              className="chip"
              data-active={lecture ? "true" : "false"}
              onClick={basculerMode}
              type="button"
            >
              {lecture ? (
                <PencilIcon className="size-3.5" />
              ) : (
                <EyeIcon className="size-3.5" />
              )}
              {lecture ? "Édition" : "Lecture"}
            </button>
            {page.canShare ? (
              <PageShareDialog pageId={pageId} title={title} />
            ) : null}
            <button
              className="chip"
              onClick={() => void snapshot()}
              type="button"
            >
              Version
            </button>
            <button
              className="chip"
              onClick={() => void openVersions()}
              type="button"
            >
              <HistoryIcon className="size-3.5" /> Historique
            </button>
            <input
              accept=".md,text/markdown,text/plain"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) {
                  void importMarkdown(file);
                }
                event.target.value = "";
              }}
              ref={fileRef}
              type="file"
            />
            <button
              className="chip"
              onClick={() => fileRef.current?.click()}
              type="button"
            >
              Importer
            </button>
            <details className="relative">
              <summary className="chip cursor-pointer list-none">
                <DownloadIcon className="size-3.5" /> Télécharger
              </summary>
              <div className="absolute right-0 z-20 mt-1 flex w-56 flex-col rounded-xl border border-border bg-popover p-1 shadow-lg">
                {(
                  [
                    ["md", "Markdown"],
                    ["txt", "Texte"],
                    ["html", "HTML"],
                    ["docx", "Word"],
                    ["pdf", "PDF"],
                    [
                      "slides-pdf",
                      `Présentation PDF (${segmentMarkdownToSlides(content, title).length} diapos)`,
                    ],
                  ] as const
                ).map(([format, label]) => (
                  <a
                    className="rounded-lg px-2 py-1.5 text-xs hover:bg-muted"
                    href={`/api/pages/${pageId}/export?format=${format}`}
                    key={format}
                  >
                    {label}
                  </a>
                ))}
              </div>
            </details>
            {page.canDelete ? (
              <button
                aria-label="Supprimer cette page"
                className="chip"
                onClick={() => void remove()}
                type="button"
              >
                <Trash2Icon className="size-3.5" />
              </button>
            ) : null}
            <button
              aria-expanded={panelOpen}
              aria-label="Afficher ou masquer mAI"
              className={cn("chip", panelOpen && "data-[active=true]")}
              data-active={panelOpen ? "true" : "false"}
              onClick={togglePanel}
              type="button"
            >
              <PanelRightIcon className="size-3.5" /> mAI
            </button>
          </>
        ) : null}
      </header>
      <div className="flex min-h-0 flex-1">
        {lecture ? (
          <PageReading
            content={content}
            defaultFont={normalizePageFont(preferences?.pagesDefaultFont)}
            title={title}
          />
        ) : (
          <MarkdownEditor
            defaultFont={normalizePageFont(preferences?.pagesDefaultFont)}
            onChange={(next) => {
              latest.current = { ...latest.current, content: next };
              setContent(next);
            }}
            onSelection={(text, anchor) => {
              setSelection(text);
              setSelectionAnchor(anchor);
            }}
            readOnly={!page.canEdit}
            value={content}
          />
        )}
        {showPanel ? (
          <aside className="fixed inset-0 z-40 flex w-full flex-col border-border/60 bg-background sm:static sm:z-auto sm:w-[420px] sm:shrink-0 sm:border-l">
            <AssistantPanel
              key={pageId}
              messages={page.messages}
              onFlushSave={flushSave}
              onPromptSaved={(customPrompt) => {
                void patchMeta({ customPrompt });
              }}
              onProposal={() => {
                void mutate();
              }}
              onUpdated={applyRemote}
              pageContent={content}
              pageId={pageId}
              pageTitle={title}
              pendingProposals={page.pendingProposals}
              prompt={page.customPrompt ?? ""}
              revision={revision}
              selection={selection}
              selectionAnchor={selectionAnchor}
            />
          </aside>
        ) : null}
      </div>
      {versionsOpen ? (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/30">
          <div className="flex h-full w-full max-w-md flex-col bg-background p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold">Historique</h2>
              <button
                className="chip"
                onClick={() => setVersionsOpen(false)}
                type="button"
              >
                Fermer
              </button>
            </div>
            {versions.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Aucune version enregistrée.
              </p>
            ) : (
              <ul className="space-y-2 overflow-y-auto">
                {versions.map((version) => (
                  <li
                    className="surface-card flex items-center justify-between gap-2"
                    key={version.id}
                  >
                    <div>
                      <p className="text-sm font-medium">{version.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {version.source} ·{" "}
                        {new Date(version.createdAt).toLocaleString("fr-FR")}
                      </p>
                    </div>
                    <button
                      className="chip"
                      onClick={() => void restore(version.id)}
                      type="button"
                    >
                      Restaurer
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
