"use client";

import {
  AlertTriangleIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
} from "@mdevs/icons";
import { useState } from "react";
import { toast } from "sonner";
import {
  buildRecoveryCodesFileContent,
  RECOVERY_CODES_FILENAME,
} from "@/lib/auth/totp/recovery-file";

type RecoveryCodesPanelProps = {
  accountLabel?: string;
  codes: string[];
  onClose?: () => void;
};

/**
 * Affichage unique des 10 codes de récupération de 40 caractères avec copie
 * rapide et téléchargement `.txt`. Les codes ne sont jamais stockés en clair
 * côté serveur et disparaissent dès fermeture explicite de ce panneau.
 */
export function RecoveryCodesPanel({
  accountLabel,
  codes,
  onClose,
}: RecoveryCodesPanelProps) {
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast.success("Codes de récupération copiés.");
    } catch {
      toast.error("Impossible de copier dans le presse-papiers.");
    }
  };

  const handleDownload = () => {
    const content = buildRecoveryCodesFileContent({ accountLabel, codes });
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = RECOVERY_CODES_FILENAME;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setDownloaded(true);
    toast.success("Fichier des codes de récupération téléchargé.");
  };

  return (
    <div className="surface-muted flex flex-col gap-3 border border-warning/30 bg-warning/10">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0 flex-1">
          <AlertTriangleIcon className="size-4 shrink-0 text-warning mt-0.5" />
          <div className="text-xs">
            <p className="font-semibold text-foreground">
              Enregistrez vos {codes.length} codes de récupération maintenant
            </p>
            <p className="text-muted-foreground mt-0.5 leading-relaxed">
              Chaque code (40 caractères, tirets et casse ignorés) est à usage
              unique et ne sera plus affiché après fermeture.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
            onClick={handleDownload}
            type="button"
          >
            {downloaded ? (
              <CheckIcon className="size-3.5 text-success" />
            ) : (
              <DownloadIcon className="size-3.5" />
            )}
            Télécharger (.txt)
          </button>
          <button
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
            onClick={handleCopy}
            type="button"
          >
            {copied ? (
              <CheckIcon className="size-3.5 text-success" />
            ) : (
              <CopyIcon className="size-3.5" />
            )}
            Copier
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {codes.map((code, index) => (
          <div
            className="flex items-center gap-2 rounded-lg border border-border/60 bg-background px-2.5 py-1.5"
            key={code}
          >
            <span className="text-[10px] font-medium text-muted-foreground select-none w-4 shrink-0">
              {String(index + 1).padStart(2, "0")}
            </span>
            <code className="font-mono text-[11px] text-foreground break-all select-all">
              {code}
            </code>
          </div>
        ))}
      </div>

      {onClose && (
        <div className="flex justify-end">
          <button
            className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
            onClick={onClose}
            type="button"
          >
            J&apos;ai enregistré mes codes
          </button>
        </div>
      )}
    </div>
  );
}
