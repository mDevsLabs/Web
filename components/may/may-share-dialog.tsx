"use client";

import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  Link2Icon,
  Loader2Icon,
  Share2Icon,
  TrashIcon,
} from "@mdevs/icons";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useMayDisplayName } from "@/hooks/use-may-display-name";

type ShareStatus = {
  active: boolean;
  createdAt: string | null;
};

/**
 * Modale « Partager » pour un message de May :
 * - Copie texte / Markdown
 * - Partage natif (navigator.share si disponible)
 * - Lien profond interne privé (`/may?message=<id>`)
 * - Lien public lecture seule (`/may/s/[token]`) avec création, copie unique et révocation.
 */
export function MayMessageShareDialog({
  messageId,
  messageText,
  onOpenChange,
  open,
}: {
  messageId: string;
  messageText: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const [status, setStatus] = useState<ShareStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const assistantName = useMayDisplayName();
  const [busy, setBusy] = useState(false);
  const [oneTimeUrl, setOneTimeUrl] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<
    "text" | "private" | "public" | null
  >(null);

  const canNativeShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setOneTimeUrl(null);
    fetch(`/api/may/messages/${encodeURIComponent(messageId)}/share`, {
      cache: "no-store",
      credentials: "same-origin",
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as ShareStatus;
      })
      .then((data) => {
        if (!cancelled && data) setStatus(data);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [messageId, open]);

  const markCopied = (key: "text" | "private" | "public") => {
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  };

  const handleCopyText = async () => {
    if (!messageText.trim()) return;
    await navigator.clipboard.writeText(messageText);
    markCopied("text");
    toast.success("Texte du message copié.");
  };

  const handleCopyPrivateLink = async () => {
    const url = `${window.location.origin}/may?message=${encodeURIComponent(messageId)}`;
    await navigator.clipboard.writeText(url);
    markCopied("private");
    toast.success(
      "Lien privé copié (accessible uniquement depuis votre compte)."
    );
  };

  const handleNativeShare = async () => {
    if (!canNativeShare) return;
    const url =
      oneTimeUrl ||
      `${window.location.origin}/may?message=${encodeURIComponent(messageId)}`;
    try {
      await navigator.share({
        text: messageText.slice(0, 600),
        title: `Message de ${assistantName} — mAI`,
        url,
      });
    } catch {
      // Annulation utilisateur silencieuse.
    }
  };

  const handleCreatePublicLink = async () => {
    setBusy(true);
    try {
      const res = await fetch(
        `/api/may/messages/${encodeURIComponent(messageId)}/share`,
        {
          credentials: "same-origin",
          method: "POST",
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        createdAt?: string;
        message?: string;
        path?: string;
      };
      if (!res.ok || !data.path) {
        toast.error(data.message || "Impossible de créer le lien public.");
        return;
      }
      const fullUrl = `${window.location.origin}${data.path}`;
      setOneTimeUrl(fullUrl);
      setStatus({ active: true, createdAt: data.createdAt ?? null });
      await navigator.clipboard.writeText(fullUrl).catch(() => {});
      markCopied("public");
      toast.success("Lien public créé et copié (affiché une seule fois).");
    } finally {
      setBusy(false);
    }
  };

  const handleRevokePublicLink = async () => {
    setBusy(true);
    try {
      const res = await fetch(
        `/api/may/messages/${encodeURIComponent(messageId)}/share`,
        {
          credentials: "same-origin",
          method: "DELETE",
        }
      );
      if (!res.ok) {
        toast.error("Impossible de révoquer ce lien.");
        return;
      }
      setOneTimeUrl(null);
      setStatus({ active: false, createdAt: null });
      toast.success("Lien public révoqué (retourne désormais 404).");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-w-md space-y-4">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Share2Icon className="size-4" />
            <span>Partager ce message</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Copiez l&apos;extrait, utilisez le partage de votre appareil ou
            créez un lien public en lecture seule révocable à tout moment.
          </DialogDescription>
        </DialogHeader>

        {/* Actions rapides */}
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={!messageText.trim()}
            onClick={() => void handleCopyText()}
            size="sm"
            type="button"
            variant="outline"
          >
            {copiedKey === "text" ? (
              <CheckIcon className="mr-1.5 size-3.5 text-success" />
            ) : (
              <CopyIcon className="mr-1.5 size-3.5" />
            )}
            Copier le texte
          </Button>

          <Button
            onClick={() => void handleCopyPrivateLink()}
            size="sm"
            type="button"
            variant="outline"
          >
            {copiedKey === "private" ? (
              <CheckIcon className="mr-1.5 size-3.5 text-success" />
            ) : (
              <Link2Icon className="mr-1.5 size-3.5" />
            )}
            Lien privé
          </Button>

          {canNativeShare ? (
            <Button
              onClick={() => void handleNativeShare()}
              size="sm"
              type="button"
              variant="outline"
            >
              <Share2Icon className="mr-1.5 size-3.5" />
              Partager…
            </Button>
          ) : null}
        </div>

        {/* Lien public lecture seule */}
        <div className="space-y-3 rounded-xl border border-border/60 bg-muted/20 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-foreground">
              Lien public lecture seule
            </p>
            {loading ? (
              <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />
            ) : status?.active ? (
              <span className="rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-medium text-success">
                Actif
              </span>
            ) : (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                Inactif
              </span>
            )}
          </div>

          <p className="text-[11.5px] leading-relaxed text-muted-foreground">
            Expose uniquement le texte de ce message (sans compte, mémoire,
            outils internes ni pièces jointes privées).
          </p>

          {oneTimeUrl ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Input
                  aria-label="Lien public lecture seule"
                  className="flex-1 font-mono text-xs"
                  readOnly
                  type="text"
                  value={oneTimeUrl}
                />
                <Button
                  aria-label="Copier le lien public"
                  onClick={async () => {
                    await navigator.clipboard
                      .writeText(oneTimeUrl)
                      .catch(() => {});
                    markCopied("public");
                    toast.success("Lien public copié.");
                  }}
                  size="icon-sm"
                  type="button"
                  variant="outline"
                >
                  {copiedKey === "public" ? (
                    <CheckIcon className="size-3.5 text-success" />
                  ) : (
                    <CopyIcon className="size-3.5" />
                  )}
                </Button>
              </div>
              <a
                className="inline-flex items-center gap-1 text-xs font-medium text-info hover:underline"
                href={oneTimeUrl}
                rel="noopener noreferrer"
                target="_blank"
              >
                <ExternalLinkIcon className="size-3" />
                Ouvrir l&apos;aperçu public
              </a>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              disabled={busy || loading || !messageText.trim()}
              onClick={() => void handleCreatePublicLink()}
              size="sm"
              type="button"
            >
              {busy ? (
                <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
              ) : (
                <Link2Icon className="mr-1.5 size-3.5" />
              )}
              {status?.active
                ? "Régénérer le lien public"
                : "Créer un lien public"}
            </Button>

            {status?.active ? (
              <Button
                className="border-destructive/40 text-destructive hover:bg-destructive/10"
                disabled={busy || loading}
                onClick={() => void handleRevokePublicLink()}
                size="sm"
                type="button"
                variant="outline"
              >
                <TrashIcon className="mr-1.5 size-3.5" />
                Révoquer
              </Button>
            ) : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
