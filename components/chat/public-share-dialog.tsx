"use client";

import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  Link2Icon,
  Loader2Icon,
  Trash2Icon,
} from "@mdevs/icons";
import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";

type ShareStatus = {
  active: boolean;
  blockedByPin: boolean;
  createdAt: string | null;
};

const fetcher = async (url: string): Promise<ShareStatus> => {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) throw new Error("Impossible de charger l'état de partage.");
  return res.json();
};

/**
 * Contrôle propriétaire de lien public lecture seule (`/c/[token]`) :
 * création, copie unique du lien, aperçu visiteur anonyme et révocation
 * immédiate (404).
 */
export function PublicChatSharePanel({ chatId }: { chatId: string }) {
  const { data, isLoading, mutate } = useSWR<ShareStatus>(
    `/api/chats/${chatId}/share`,
    fetcher,
    { revalidateOnFocus: false }
  );
  const [oneTimeUrl, setOneTimeUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCreate = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/chats/${chatId}/share`, {
        credentials: "same-origin",
        method: "POST",
      });
      const json = (await res.json()) as {
        message?: string;
        path?: string;
      };
      if (!res.ok || !json.path) {
        toast.error(json.message || "Impossible de créer le lien public.");
        return;
      }
      const fullUrl = `${window.location.origin}${json.path}`;
      setOneTimeUrl(fullUrl);
      await navigator.clipboard.writeText(fullUrl).catch(() => undefined);
      toast.success("Lien public créé et copié (affiché une seule fois).");
      await mutate();
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/chats/${chatId}/share`, {
        credentials: "same-origin",
        method: "DELETE",
      });
      if (!res.ok) {
        toast.error("Impossible de révoquer le lien.");
        return;
      }
      setOneTimeUrl(null);
      toast.success("Lien public révoqué (retourne désormais 404).");
      await mutate();
    } finally {
      setBusy(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2Icon className="size-3.5 animate-spin" />
        Chargement...
      </div>
    );
  }

  if (data?.blockedByPin) {
    return (
      <p className="text-xs text-warning">
        Conversation verrouillée par code PIN : le partage public lecture seule
        est désactivé.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">
        Un lien public lecture seule expose uniquement les messages texte de
        cette discussion (sans outils internes, mémoire ni pièces jointes
        privées).
      </p>

      {oneTimeUrl && (
        <div className="surface-muted flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <input
              aria-label="Lien public lecture seule"
              className="field-input flex-1 text-xs font-mono"
              readOnly
              type="text"
              value={oneTimeUrl}
            />
            <button
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs hover:bg-muted cursor-pointer"
              onClick={async () => {
                await navigator.clipboard
                  .writeText(oneTimeUrl)
                  .catch(() => undefined);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              type="button"
            >
              {copied ? (
                <CheckIcon className="size-3.5 text-success" />
              ) : (
                <CopyIcon className="size-3.5" />
              )}
            </button>
          </div>
          <a
            className="inline-flex items-center gap-1 text-xs text-foreground underline underline-offset-2"
            href={oneTimeUrl}
            rel="noopener noreferrer"
            target="_blank"
          >
            <ExternalLinkIcon className="size-3" />
            Aperçu visiteur anonyme
          </a>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          className="inline-flex items-center gap-1.5 rounded-xl bg-foreground text-background px-3.5 py-2 text-xs font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"
          disabled={busy}
          onClick={handleCreate}
          type="button"
        >
          {busy ? (
            <Loader2Icon className="size-3.5 animate-spin" />
          ) : (
            <Link2Icon className="size-3.5" />
          )}
          {data?.active
            ? "Régénérer le lien public"
            : "Créer un lien public lecture seule"}
        </button>

        {data?.active && (
          <button
            className="inline-flex items-center gap-1.5 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2 text-xs font-medium text-destructive hover:bg-destructive/15 disabled:opacity-50 cursor-pointer"
            disabled={busy}
            onClick={handleRevoke}
            type="button"
          >
            <Trash2Icon className="size-3.5" />
            Révoquer le lien
          </button>
        )}
      </div>
    </div>
  );
}
