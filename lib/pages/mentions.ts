/**
 * Extraction et mise en forme des mentions `@` dans l'assistant Pages.
 *
 * Permet de citer la sélection active, un titre/section Markdown, un
 * paragraphe ou la page entière, puis d'afficher les citations comme badges
 * compacts dans la bulle utilisateur.
 */

export type PageMentionKind = "selection" | "page" | "section" | "paragraph";

export interface PageMentionItem {
  id: string;
  kind: PageMentionKind;
  label: string;
  preview: string;
  tag: string;
  text: string;
}

const MENTIONS_MARKER = "\n\n[Références mentionnées]\n";
const MAX_SECTION_COUNT = 10;
const MAX_PARAGRAPH_COUNT = 6;
const MAX_MENTION_CHARS = 2500;

function makePreview(text: string, maxLength = 90): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

/**
 * Construit la liste des extraits mentionnables via `@` pour la page ouverte.
 */
export function extractPageMentionOptions(params: {
  pageContent?: string;
  pageTitle?: string;
  selection?: string;
}): PageMentionItem[] {
  const items: PageMentionItem[] = [];
  const selection = params.selection?.trim() ?? "";
  const content = params.pageContent ?? "";
  const trimmedContent = content.trim();

  if (selection) {
    items.push({
      id: "selection",
      kind: "selection",
      label: "Sélection actuelle",
      tag: "@sélection",
      preview: makePreview(selection),
      text: selection,
    });
  }

  if (trimmedContent) {
    items.push({
      id: "page",
      kind: "page",
      label: params.pageTitle?.trim()
        ? `Page : ${params.pageTitle.trim()}`
        : "Toute la page",
      tag: "@page",
      preview: makePreview(trimmedContent),
      text: trimmedContent,
    });
  }

  if (!trimmedContent) {
    return items;
  }

  const lines = content.split("\n");
  const headings: Array<{ lineIndex: number; level: number; title: string }> =
    [];

  for (let i = 0; i < lines.length; i++) {
    const match = lines[i]?.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (match) {
      headings.push({
        level: match[1].length,
        lineIndex: i,
        title: match[2].trim(),
      });
    }
  }

  for (let i = 0; i < headings.length && i < MAX_SECTION_COUNT; i++) {
    const current = headings[i];
    if (!current) continue;
    let endLine = lines.length;
    for (let j = i + 1; j < headings.length; j++) {
      const candidate = headings[j];
      if (candidate && candidate.level <= current.level) {
        endLine = candidate.lineIndex;
        break;
      }
    }
    const sectionText = lines
      .slice(current.lineIndex, endLine)
      .join("\n")
      .trim();
    if (!sectionText) continue;
    items.push({
      id: `section-${i + 1}`,
      kind: "section",
      label: current.title,
      tag: `@section-${i + 1}`,
      preview: makePreview(sectionText),
      text: sectionText,
    });
  }

  const blocks = content
    .split(/\n{2,}/)
    .map((block) =>
      block
        .split("\n")
        .filter((line) => !/^\s*#{1,6}\s+/.test(line))
        .join("\n")
        .trim()
    )
    .filter((block) => block.length > 0);

  for (let i = 0; i < blocks.length && i < MAX_PARAGRAPH_COUNT; i++) {
    const block = blocks[i];
    if (!block) continue;
    items.push({
      id: `paragraph-${i + 1}`,
      kind: "paragraph",
      label: `Paragraphe ${i + 1}`,
      tag: `@bloc-${i + 1}`,
      preview: makePreview(block),
      text: block,
    });
  }

  return items;
}

/**
 * Assemble la consigne utilisateur avec les extraits mentionnés pour le modèle.
 */
export function buildPagePromptWithMentions(
  prompt: string,
  mentions: PageMentionItem[]
): string {
  const cleanPrompt = prompt.trim();
  if (mentions.length === 0) {
    return cleanPrompt;
  }
  const blocks = mentions.map((mention) => {
    const excerpt =
      mention.text.length > MAX_MENTION_CHARS
        ? `${mention.text.slice(0, MAX_MENTION_CHARS)}…`
        : mention.text;
    const quoted = excerpt.replace(/\n/g, "\n> ");
    return `### ${mention.label}\n> ${quoted}`;
  });
  return `${cleanPrompt}${MENTIONS_MARKER}${blocks.join("\n\n")}`;
}

/**
 * Sépare la consigne visible des extraits `[Références mentionnées]` pour
 * afficher ces derniers sous forme de badges compacts dans la bulle.
 */
export function splitPagePromptMentions(rawText: string): {
  text: string;
  labels: string[];
} {
  const idx = rawText.indexOf(MENTIONS_MARKER);
  if (idx === -1) {
    return { labels: [], text: rawText };
  }
  const text = rawText.slice(0, idx).trim();
  const tail = rawText.slice(idx + MENTIONS_MARKER.length);
  const labels = Array.from(tail.matchAll(/^###\s+(.+)$/gm)).map((m) =>
    m[1].trim()
  );
  return { labels, text };
}
