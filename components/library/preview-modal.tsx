import { CopyIcon, DownloadIcon, SparklesIcon } from "@mdevs/icons";
import { BotGlyph } from "@/components/agents/bot-avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { type CloudFile, formatBytes, getFileIcon } from "./library-types";

/**
 * URL d'aperçu sûre (M-47).
 *
 * `previewFile.url` vient d'une ligne de bibliothèque, pas d'une constante :
 * elle est rendue dans un `<iframe>`, un `<video>` et des `href`. Un
 * `javascript:` ou un `data:text/html` y exécuterait du contenu sous l'origine
 * mAI. On n'accepte donc qu'un chemin interne (`/…`, jamais `//hôte`) ou une
 * URL absolue `http:`/`https:`.
 */
export function safePreviewUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const value = raw.trim();
  if (!value || /[\u0000-\u001F\u007F]/.test(value)) {
    return null;
  }
  // Un antislash est normalisé en `/` par les navigateurs : `/\evil.com`
  // devenait `//evil.com`, une URL absolue déguisée en chemin interne.
  if (value.includes("\\")) {
    return null;
  }
  // Chemin interne : une seule barre, sinon `//evil.com` est une URL absolue.
  if (value.startsWith("/")) {
    return value.startsWith("//") ? null : value;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

export function PreviewModal({
  previewFile,
  setPreviewFile,
  currentModelSupportsFiles,
  handleAskAIWithFile,
  handleSummarizeFile,
  copyFileLink,
}: {
  previewFile: CloudFile | null;
  setPreviewFile: (file: CloudFile | null) => void;
  currentModelSupportsFiles: boolean;
  handleAskAIWithFile: (file: CloudFile) => void;
  handleSummarizeFile: (file: CloudFile) => void;
  copyFileLink: (url: string) => void;
}) {
  const previewUrl = previewFile ? safePreviewUrl(previewFile.url) : null;
  return (
    <Dialog
      onOpenChange={(open) => !open && setPreviewFile(null)}
      open={Boolean(previewFile)}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="truncate pr-4">
            {previewFile?.original_name}
          </DialogTitle>
          <DialogDescription>
            {previewFile && formatBytes(previewFile.size_bytes)} •{" "}
            {previewFile?.mime_type}
          </DialogDescription>
        </DialogHeader>

        <div className="my-3 flex min-h-48 flex-col items-center justify-center overflow-hidden rounded-xl border border-border/40 bg-muted/30 p-4">
          {previewFile &&
          previewUrl &&
          previewFile.mime_type.startsWith("image/") ? (
            <img
              alt={previewFile.original_name}
              className="max-h-80 w-auto rounded-lg object-contain shadow-sm"
              loading="lazy"
              src={previewUrl}
            />
          ) : previewFile &&
            previewUrl &&
            previewFile.mime_type.startsWith("video/") ? (
            <video className="max-h-80 w-full rounded-lg" controls>
              <source src={previewUrl} type={previewFile.mime_type} />
              Votre navigateur ne prend pas en charge la lecture de vidéos.
            </video>
          ) : previewFile &&
            previewUrl &&
            previewFile.mime_type.startsWith("audio/") ? (
            <audio className="w-full" controls>
              <source src={previewUrl} type={previewFile.mime_type} />
              Votre navigateur ne prend pas en charge la lecture audio.
            </audio>
          ) : previewFile &&
            previewUrl &&
            previewFile.mime_type === "application/pdf" ? (
            // Un PDF est un document actif (JavaScript embarqué) : `sandbox=""`
            // le prive de scripts et d'origine, et `no-referrer` évite de
            // transmettre l'URL signée à un éventuel sous-chargement.
            <iframe
              className="h-[60vh] w-full rounded-lg border bg-white"
              referrerPolicy="no-referrer"
              sandbox=""
              src={previewUrl}
              title={previewFile.original_name}
            />
          ) : previewFile &&
            previewUrl &&
            (previewFile.mime_type.startsWith("text/") ||
              previewFile.mime_type === "application/json" ||
              previewFile.original_name.endsWith(".md") ||
              previewFile.original_name.endsWith(".csv") ||
              previewFile.original_name.endsWith(".txt")) ? (
            <div className="max-h-80 w-full overflow-auto whitespace-pre-wrap rounded-lg border bg-background p-3 font-mono text-xs">
              <a
                className="mb-2 inline-block text-xs text-primary underline"
                href={previewUrl}
                rel="noopener noreferrer"
                target="_blank"
              >
                Ouvrir le fichier texte
              </a>
              <div className="text-muted-foreground">
                Aperçu texte disponible via ouverture.
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 p-6 text-center">
              <div className="rounded-2xl bg-muted/80 p-4">
                {previewFile &&
                  getFileIcon(previewFile.mime_type, previewFile.original_name)}
              </div>
              <p className="max-w-xs text-xs text-muted-foreground">
                Aperçu direct non disponible pour ce format. Vous pouvez
                l'ouvrir ou le télécharger directement.
              </p>
            </div>
          )}
        </div>

        <DialogFooter className="flex-col items-stretch justify-between gap-2.5 border-t border-border/40 pt-2 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              className="gap-1.5 rounded-xl text-xs"
              disabled={!currentModelSupportsFiles}
              onClick={() => previewFile && handleAskAIWithFile(previewFile)}
              size="sm"
              type="button"
              variant="default"
            >
              <BotGlyph className="size-3.5" />
              Discuter avec ce fichier
            </Button>

            <Button
              className="gap-1.5 rounded-xl text-xs"
              disabled={!currentModelSupportsFiles}
              onClick={() => previewFile && handleSummarizeFile(previewFile)}
              size="sm"
              type="button"
              variant="secondary"
            >
              <SparklesIcon className="size-3.5" />
              Résumé IA
            </Button>
          </div>

          <div className="flex items-center justify-end gap-2">
            <Button
              className="gap-1.5 rounded-xl text-xs"
              onClick={() => previewUrl && copyFileLink(previewUrl)}
              size="sm"
              type="button"
              variant="outline"
            >
              <CopyIcon className="size-3.5" />
              Copier lien
            </Button>

            <a
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-foreground px-3 py-2 text-xs font-medium text-background transition-opacity hover:opacity-90"
              href={previewUrl ?? undefined}
              rel="noopener noreferrer"
              target="_blank"
            >
              <DownloadIcon className="size-3.5" />
              Ouvrir
            </a>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
