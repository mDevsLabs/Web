"use client";

import { CopyIcon, Share2Icon } from "@mdevs/icons";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { PageShareView } from "@/lib/pages/types";
import { confirmInApp } from "@/lib/ui/app-dialog";

type ReponsePartage = { share: PageShareView | null };

/**
 * Gestion du lien public d'une page.
 *
 * Le jeton est créé et révoqué par le serveur ; le dialogue ne fait
 * qu'afficher l'URL relative renvoyée. Aucune donnée du compte n'entre dans
 * la réponse publique.
 */
export function PageShareDialog({
  pageId,
  title,
}: {
  pageId: string;
  title: string;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [share, setShare] = useState<PageShareView | null>(null);
  const [chargement, setChargement] = useState(false);
  const [action, setAction] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!ouvert) {
      return;
    }
    const controleur = new AbortController();
    setChargement(true);
    setMessage(null);
    fetch(`/api/pages/${pageId}/share`, { signal: controleur.signal })
      .then(async (response) => {
        const body = (await response
          .json()
          .catch(() => null)) as ReponsePartage | null;
        if (!response.ok) {
          throw new Error(
            (body as { message?: string } | null)?.message ??
              "Le partage n'a pas pu être chargé."
          );
        }
        setShare(body?.share ?? null);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        setMessage(
          error instanceof Error
            ? error.message
            : "Le partage n'a pas pu être chargé."
        );
      })
      .finally(() => {
        if (!controleur.signal.aborted) {
          setChargement(false);
        }
      });
    return () => controleur.abort();
  }, [ouvert, pageId]);

  useEffect(() => {
    if (!ouvert) {
      return;
    }
    const fermer = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOuvert(false);
      }
    };
    window.addEventListener("keydown", fermer);
    return () => window.removeEventListener("keydown", fermer);
  }, [ouvert]);

  const lien = useMemo(() => {
    if (!share?.enabled) {
      return "";
    }
    const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
    return `${window.location.origin}${base}${share.path}`;
  }, [share]);

  async function agir(
    method: "DELETE" | "POST",
    body?: { action: "enable" | "rotate" }
  ) {
    setAction(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/pages/${pageId}/share`, {
        body: body ? JSON.stringify(body) : undefined,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        method,
      });
      const result = (await response.json().catch(() => null)) as
        | (ReponsePartage & { message?: string })
        | null;
      if (!response.ok) {
        throw new Error(result?.message ?? "L'opération sur le lien a échoué.");
      }
      setShare(result?.share ?? null);
      setMessage(
        method === "DELETE"
          ? "Lien révoqué. L'ancienne adresse ne fonctionne plus."
          : body?.action === "rotate"
            ? "Nouveau lien créé. L'ancienne adresse ne fonctionne plus."
            : "Lien public activé."
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "L'opération sur le lien a échoué."
      );
    } finally {
      setAction(false);
    }
  }

  async function copier() {
    if (!lien) {
      return;
    }
    try {
      await navigator.clipboard.writeText(lien);
      setMessage("Lien copié dans le presse-papiers.");
    } catch {
      setMessage("La copie a échoué. Sélectionnez le lien pour le copier.");
    }
  }

  async function revoquer() {
    const ok = await confirmInApp(
      "Révoquer le lien public ? Toute personne qui le possède perdra l'accès."
    );
    if (!ok) {
      return;
    }
    await agir("DELETE");
  }

  return (
    <>
      <button
        aria-label="Partager la page"
        className="chip"
        onClick={() => setOuvert(true)}
        type="button"
      >
        <Share2Icon className="size-3.5" /> Partager
      </button>
      {ouvert ? (
        <div
          aria-label="Partage de la page"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setOuvert(false);
            }
          }}
          role="dialog"
        >
          <div className="surface-card flex w-full max-w-md flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Partager « {title} »</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Toute personne disposant du lien peut lire la page sans
                  compte. Elle ne voit ni vos messages ni vos consignes.
                </p>
              </div>
              <button
                aria-label="Fermer"
                className="chip"
                onClick={() => setOuvert(false)}
                type="button"
              >
                Fermer
              </button>
            </div>

            {chargement ? (
              <p className="text-sm text-muted-foreground">Chargement…</p>
            ) : (
              <>
                {share?.enabled ? (
                  <div className="flex flex-col gap-2">
                    <label
                      className="text-xs font-medium"
                      htmlFor="page-share-url"
                    >
                      Lien public
                    </label>
                    <div className="flex gap-2">
                      <input
                        className="field-input h-9 min-w-0 flex-1 px-2.5 font-mono text-xs"
                        id="page-share-url"
                        onFocus={(event) => event.target.select()}
                        readOnly
                        value={lien}
                      />
                      <button
                        className="chip"
                        disabled={action}
                        onClick={() => void copier()}
                        type="button"
                      >
                        <CopyIcon className="size-3.5" /> Copier
                      </button>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Lien actif depuis le{" "}
                      {new Date(share.createdAt).toLocaleDateString("fr-FR")}.
                    </p>
                  </div>
                ) : (
                  <p className="rounded-xl border border-border/60 bg-muted/20 px-3 py-2 text-sm text-muted-foreground">
                    {share?.revokedAt
                      ? `Lien révoqué le ${new Date(share.revokedAt).toLocaleDateString("fr-FR")}.`
                      : "Aucun lien public pour cette page."}
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  {share ? null : (
                    <button
                      className="chip"
                      data-active="true"
                      disabled={action}
                      onClick={() => void agir("POST", { action: "enable" })}
                      type="button"
                    >
                      Créer un lien
                    </button>
                  )}
                  {share && !share.enabled ? (
                    <button
                      className="chip"
                      data-active="true"
                      disabled={action}
                      onClick={() => void agir("POST", { action: "rotate" })}
                      type="button"
                    >
                      Créer un nouveau lien
                    </button>
                  ) : null}
                  {share?.enabled ? (
                    <>
                      <button
                        className="chip"
                        disabled={action}
                        onClick={() => void agir("POST", { action: "rotate" })}
                        type="button"
                      >
                        Nouveau lien
                      </button>
                      <button
                        className="chip"
                        disabled={action}
                        onClick={() => void revoquer()}
                        type="button"
                      >
                        Révoquer
                      </button>
                    </>
                  ) : null}
                </div>

                {message ? (
                  <p className="text-xs text-muted-foreground">{message}</p>
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
