"use client";

import { sanitizeText } from "@/lib/utils";
import { Shimmer } from "../ai-elements/shimmer";
import { useDataStream } from "./data-stream-provider";

export function WaitingText() {
  const { waitingStatus } = useDataStream();
  const waitingText = waitingStatus?.message ?? "Réflexion";

  return (
    <div className="flex min-h-[calc(13px*1.65)] min-w-0 items-center text-[13px] leading-[1.65]">
      <Shimmer
        as="span"
        className="font-medium whitespace-normal break-words"
        duration={1}
      >
        {waitingText}
      </Shimmer>
    </div>
  );
}

export function escapeRegExp(str: string) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Retire uniquement les balises XML `<plan_source>` de l'affichage des messages
 * utilisateur tout en préservant le texte du plan (et sans altérer le prompt
 * envoyé au modèle côté serveur).
 */
export function stripPlanSourceTags(text: string): string {
  if (!text.includes("plan_source>")) {
    return text;
  }
  return text
    .replace(/\n?<plan_source>\n?/g, "\n")
    .replace(/\n?<\/plan_source>\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function HighlightedText({
  text,
  query,
  isCurrent,
}: {
  text: string;
  query?: string;
  isCurrent?: boolean;
}) {
  if (!query?.trim()) {
    return <>{sanitizeText(text)}</>;
  }
  const q = query.trim();
  if (q.length === 0) {
    return <>{sanitizeText(text)}</>;
  }
  const regex = new RegExp(`(${escapeRegExp(q)})`, "gi");
  const parts = text.split(regex);
  if (parts.length <= 1) {
    return <>{sanitizeText(text)}</>;
  }
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === q.toLowerCase() ? (
          <mark
            className={
              isCurrent
                ? "bg-warning text-warning-foreground rounded px-0.5"
                : "bg-warning/25 text-foreground rounded px-0.5"
            }
            key={i}
          >
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

export function isToolErrorPayload(output: unknown): boolean {
  if (!output || typeof output !== "object") return false;
  const obj = output as Record<string, unknown>;
  if (obj.isError === true) return true;
  if (
    "error" in obj &&
    obj.error !== undefined &&
    obj.error !== null &&
    obj.error !== false
  )
    return true;
  return false;
}

export function extractToolErrorMessage(
  output: unknown,
  fallback?: string
): string | undefined {
  if (!output || typeof output !== "object") return fallback;
  const obj = output as Record<string, unknown>;
  if (typeof obj.error === "string" && obj.error.trim()) return obj.error;
  if (fallback) return fallback;
  if (obj.error) return JSON.stringify(obj.error);
  return undefined;
}
