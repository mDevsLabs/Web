/**
 * Segmentation pure (client-safe & testable) d'une Page Markdown en diapositives
 * de présentation (Lot G).
 *
 * Règles :
 * - Chaque titre (`#`, `##`, `###`) démarre une diapositive.
 * - Les blocs de code clôturés (```) et les listes ne sont jamais coupés au
 *   milieu.
 * - Plafond strict : `MAX_PRESENTATION_SLIDES = 60`.
 * - Une Page sans titre (ou vide) produit toujours 1 diapositive valide, jamais
 *   une erreur.
 */

export const MAX_PRESENTATION_SLIDES = 60;

export type SlideBlock =
  | { kind: "code"; language: string; text: string }
  | { items: string[]; kind: "list" }
  | { kind: "paragraph"; text: string };

export type PresentationSlide = {
  blocks: SlideBlock[];
  body: string;
  index: number;
  level: number;
  title: string;
};

const HEADING_RE = /^(#{1,3})\s+(.+?)\s*#*$/;
const LIST_ITEM_RE = /^\s*(?:[-*+]|\d+\.)\s+(.+)$/;

function parseSlideBlocks(rawBody: string): SlideBlock[] {
  const lines = rawBody.replace(/\r\n/g, "\n").split("\n");
  const blocks: SlideBlock[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    // Bloc de code clôturé : conservé intégralement dans un seul bloc.
    if (trimmed.startsWith("```")) {
      const language = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      i += 1; // sauter la clôture ```
      blocks.push({ kind: "code", language, text: codeLines.join("\n") });
      continue;
    }

    // Liste : regroupée intégralement dans un seul bloc.
    if (LIST_ITEM_RE.test(line)) {
      const items: string[] = [];
      while (i < lines.length && LIST_ITEM_RE.test(lines[i] ?? "")) {
        const m = LIST_ITEM_RE.exec(lines[i] ?? "");
        if (m?.[1]) {
          items.push(m[1].trim());
        }
        i += 1;
      }
      if (items.length > 0) {
        blocks.push({ items, kind: "list" });
      }
      continue;
    }

    // Paragraphe ordinaire
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      (lines[i] ?? "").trim() !== "" &&
      !(lines[i] ?? "").trim().startsWith("```") &&
      !LIST_ITEM_RE.test(lines[i] ?? "")
    ) {
      paraLines.push((lines[i] ?? "").trim());
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ kind: "paragraph", text: paraLines.join(" ") });
    }
  }

  return blocks;
}

export function segmentMarkdownToSlides(
  markdown: string,
  fallbackTitle = "Présentation"
): PresentationSlide[] {
  const cleanFallback = fallbackTitle.trim() || "Présentation";
  const lines = (markdown || "").replace(/\r\n/g, "\n").split("\n");

  const rawSlides: Array<{ level: number; lines: string[]; title: string }> =
    [];
  let inFence = false;
  let current: { level: number; lines: string[]; title: string } | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) {
      inFence = !inFence;
      if (!current) {
        current = { level: 1, lines: [], title: cleanFallback };
      }
      current.lines.push(line);
      continue;
    }

    if (!inFence) {
      const heading = HEADING_RE.exec(trimmed);
      if (heading) {
        if (current) {
          rawSlides.push(current);
        }
        current = {
          level: heading[1].length,
          lines: [],
          title: heading[2].trim() || cleanFallback,
        };
        continue;
      }
    }

    if (current) {
      current.lines.push(line);
    } else if (trimmed) {
      current = { level: 1, lines: [line], title: cleanFallback };
    }
  }

  if (current) {
    rawSlides.push(current);
  }

  if (rawSlides.length === 0) {
    return [
      {
        blocks: [],
        body: "",
        index: 0,
        level: 1,
        title: cleanFallback,
      },
    ];
  }

  return rawSlides.slice(0, MAX_PRESENTATION_SLIDES).map((slide, index) => {
    const body = slide.lines.join("\n").trim();
    return {
      blocks: parseSlideBlocks(body),
      body,
      index,
      level: slide.level,
      title: slide.title,
    };
  });
}
