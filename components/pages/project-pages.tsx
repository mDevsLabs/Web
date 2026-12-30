"use client";

import { ClockIcon, FileTextIcon, PlusIcon } from "@mdevs/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import type { PageListResponse } from "@/lib/pages/types";
import { fetcher } from "@/lib/utils";

export function ProjectPages({
  canContribute = true,
  onChanged,
  projectId,
}: {
  canContribute?: boolean;
  onChanged?: () => void;
  projectId: string;
}) {
  const router = useRouter();
  const { data, mutate } = useSWR<PageListResponse>(
    `/api/pages?projectId=${projectId}`,
    fetcher
  );
  const { data: owned, mutate: mutateOwned } = useSWR<PageListResponse>(
    "/api/pages",
    fetcher
  );
  const [attachId, setAttachId] = useState("");
  const candidates =
    owned?.pages.filter(
      (page) => page.canEdit && page.projectId !== projectId
    ) ?? [];

  async function create() {
    const response = await fetch("/api/pages", {
      body: JSON.stringify({ projectId, title: "Sans titre" }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      toast.error(body?.message ?? "Impossible de créer la page.");
      return;
    }
    router.push(`/pages/${body.page.id}`);
  }

  async function attach() {
    if (!attachId) {
      return;
    }
    const response = await fetch(`/api/pages/${attachId}`, {
      body: JSON.stringify({ projectId }),
      headers: { "Content-Type": "application/json" },
      method: "PATCH",
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      toast.error(body?.message ?? "Impossible de rattacher la page.");
      return;
    }
    setAttachId("");
    await Promise.all([mutate(), mutateOwned()]);
    onChanged?.();
  }

  async function detach(id: string) {
    const response = await fetch(`/api/pages/${id}`, {
      body: JSON.stringify({ projectId: null }),
      headers: { "Content-Type": "application/json" },
      method: "PATCH",
    });
    if (!response.ok) {
      toast.error("Impossible de détacher la page.");
      return;
    }
    await Promise.all([mutate(), mutateOwned()]);
    onChanged?.();
  }

  return (
    <div className="overflow-hidden rounded-xl border">
      <div className="flex items-center justify-between gap-2 border-b bg-muted/20 px-4 py-3">
        <h2 className="inline-flex items-center gap-2 font-semibold text-sm">
          <FileTextIcon className="size-4" /> Pages du projet
        </h2>
        {canContribute ? (
          <button className="chip" onClick={() => void create()} type="button">
            <PlusIcon className="size-3.5" /> Nouvelle page
          </button>
        ) : null}
      </div>
      <div className="flex flex-col gap-3 p-4">
        <p className="text-xs text-muted-foreground">
          Les pages rattachées à ce projet font partie de ses instructions et
          alimentent automatiquement les discussions et l&apos;assistant IA du
          projet.
        </p>
        {canContribute && candidates.length > 0 ? (
          <div className="flex gap-2">
            <select
              aria-label="Rattacher une page existante"
              className="field-input h-8 flex-1 px-2.5 py-0 text-xs leading-normal"
              onChange={(event) => setAttachId(event.target.value)}
              value={attachId}
            >
              <option value="">Rattacher une page…</option>
              {candidates.map((page) => (
                <option key={page.id} value={page.id}>
                  {page.title}
                </option>
              ))}
            </select>
            <button
              className="chip"
              disabled={!attachId}
              onClick={() => void attach()}
              type="button"
            >
              Ajouter
            </button>
          </div>
        ) : null}
        {data && data.pages.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Aucune page dans ce projet.
          </p>
        ) : null}
        <ul className="flex flex-col gap-2">
          {data?.pages.map((page) => (
            <li
              className="flex items-start justify-between gap-3"
              key={page.id}
            >
              <Link
                className="min-w-0 flex-1 text-sm hover:underline"
                href={`/pages/${page.id}`}
              >
                <span className="block truncate font-medium">
                  {page.title}
                  {page.canEdit ? "" : " · lecture seule"}
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                  {page.excerpt || "Page vide"}
                </span>
                <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                  <ClockIcon className="size-3" />
                  {(page.wordCount ?? 0).toLocaleString("fr-FR")} mots ·{" "}
                  {new Date(page.updatedAt).toLocaleDateString("fr-FR")}
                </span>
              </Link>
              {page.canDetach ? (
                <button
                  className="chip"
                  onClick={() => void detach(page.id)}
                  type="button"
                >
                  Détacher
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
