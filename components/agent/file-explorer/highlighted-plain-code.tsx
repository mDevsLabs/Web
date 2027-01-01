"use client";

import { useEffect, useMemo, useRef } from "react";
import type { InFileMatch } from "@/lib/code/file-explorer-utils";
import { cn } from "@/lib/utils";

/**
 * Affichage brut avec numéros de ligne et surlignage des occurrences trouvées
 * lors d'une recherche intra-fichier.
 */
export function HighlightedPlainCode({
  activeMatchIndex,
  lines,
  matches,
  showLineNumbers,
  wrapLines,
}: {
  activeMatchIndex: number;
  lines: readonly string[];
  matches: readonly InFileMatch[];
  showLineNumbers: boolean;
  wrapLines: boolean;
}) {
  const activeMatchRef = useRef<HTMLElement | null>(null);

  const matchesByLine = useMemo(() => {
    const map = new Map<
      number,
      Array<{ end: number; globalIdx: number; start: number }>
    >();
    matches.forEach((m, globalIdx) => {
      const list = map.get(m.lineIndex) ?? [];
      list.push({ end: m.end, globalIdx, start: m.start });
      map.set(m.lineIndex, list);
    });
    return map;
  }, [matches]);

  useEffect(() => {
    if (activeMatchIndex >= 0 && matches.length > 0 && activeMatchRef.current) {
      activeMatchRef.current.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [activeMatchIndex, matches.length]);

  const gutterWidth = Math.max(2, String(lines.length).length);

  return (
    <pre
      className={cn(
        "m-0 p-3 font-mono text-[11.5px] leading-5 text-foreground",
        wrapLines ? "whitespace-pre-wrap break-words" : "whitespace-pre"
      )}
    >
      {lines.map((line, lineIndex) => {
        const lineMatches = matchesByLine.get(lineIndex);
        let renderedLine: React.ReactNode = line || "\u200B";
        if (lineMatches && lineMatches.length > 0) {
          const chunks: React.ReactNode[] = [];
          let cursor = 0;
          for (const match of lineMatches) {
            if (match.start > cursor) {
              chunks.push(line.slice(cursor, match.start));
            }
            const isActive = match.globalIdx === activeMatchIndex;
            chunks.push(
              <mark
                className={cn(
                  "rounded-xs px-0.5",
                  isActive
                    ? "bg-warning text-background font-semibold"
                    : "bg-warning/25 text-foreground"
                )}
                key={`${lineIndex}-${match.globalIdx}`}
                ref={isActive ? activeMatchRef : undefined}
              >
                {line.slice(match.start, match.end)}
              </mark>
            );
            cursor = match.end;
          }
          if (cursor < line.length) {
            chunks.push(line.slice(cursor));
          }
          renderedLine = chunks;
        }

        return (
          <div className="flex items-start" key={lineIndex}>
            {showLineNumbers ? (
              <span
                aria-hidden="true"
                className="mr-3 shrink-0 select-none text-right text-muted-foreground/60"
                style={{ minWidth: `${gutterWidth}ch` }}
              >
                {lineIndex + 1}
              </span>
            ) : null}
            <span className="min-w-0 flex-1">{renderedLine}</span>
          </div>
        );
      })}
    </pre>
  );
}
