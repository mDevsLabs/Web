/**
 * Panneau de réflexion Vibe.
 *
 * La réflexion est arrivée du fournisseur (OpenRouter) et a été persistée dans
 * `mai_messages.reasoning` ; ce composant la rend en Markdown, repliable.
 * Les classes suivent le thème de Vibe (`vibe-dark:`), jamais celui de l'hôte.
 */

import {
  BrainIcon as Brain,
  ChevronDownIcon as ChevronDown,
} from "@mdevs/icons";
import { useState } from "react";
import { renderRichMarkdown } from "@/components/vibe/common/richMarkdown";
import { sanitizeRichHtml } from "@/components/vibe/common/richSanitizer";

export function MaiReasoning({
  text,
  defaultOpen = false,
}: {
  text?: string | null;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [copied, setCopied] = useState(false);
  const value = (text ?? "").trim();
  if (!value) {
    return null;
  }
  const html = sanitizeRichHtml(renderRichMarkdown(value));
  return (
    <div className="mb-3 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] vibe-dark:border-zinc-800/80 vibe-dark:bg-zinc-900/60">
      <div className="flex items-center justify-between gap-2 px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-[var(--text-secondary)] vibe-dark:text-zinc-400">
        <button
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left hover:text-[var(--text-primary)] vibe-dark:hover:text-zinc-200 transition-colors"
          onClick={() => setOpen((current) => !current)}
          type="button"
        >
          <Brain className="h-3.5 w-3.5 shrink-0" />
          <span>Réflexion</span>
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>
        <button
          className="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-[var(--text-secondary)] hover:bg-[var(--chat-hover)] hover:text-[var(--text-primary)] vibe-dark:text-zinc-400 vibe-dark:hover:bg-zinc-800 vibe-dark:hover:text-zinc-100 transition-colors"
          onClick={() => {
            navigator.clipboard
              .writeText(value)
              .then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2000);
              })
              .catch(() => {});
          }}
          type="button"
        >
          {copied ? "Copié" : "Copier"}
        </button>
      </div>
      {open ? (
        <div
          className="border-t border-zinc-800/80 px-3 py-2.5 text-[11px] leading-relaxed text-zinc-300"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: HTML produit par renderRichMarkdown puis sanitizeRichHtml.
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : null}
    </div>
  );
}
