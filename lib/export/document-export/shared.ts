/**
 * Primitives partagées entre les exports HTML, texte brut, DOCX et PDF.
 */

import MarkdownItConstructor, {
  type MarkdownIt,
  type Token as MarkdownItToken,
} from "markdown-it";
import {
  type PageFont,
  type PageMarkAttrs,
  takePageMarkSegments,
} from "@/lib/pages/style";

export type DocumentExportFormat = "html" | "md";

export const DOCUMENT_EXPORT_MIME: Record<
  "docx" | "html" | "md" | "pdf" | "txt",
  string
> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  html: "text/html;charset=utf-8",
  md: "text/markdown;charset=utf-8",
  pdf: "application/pdf",
  txt: "text/plain;charset=utf-8",
};

/** Slug minimal : accents translittérés, caractères non sûrs en tiret. */
export function buildExportFilename(title: string, extension: string): string {
  const slug = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  const safe = slug || "document";
  return `${safe}.${extension}`;
}

export function createMarkdownRenderer(): MarkdownIt {
  return new MarkdownItConstructor({
    // html:false => le HTML brut est échappé, jamais interprété.
    html: false,
    linkify: true,
    typographer: false,
  });
}

export type InlineRun = {
  font: PageFont | null;
  link?: string;
  text: string;
  tone: PageMarkAttrs["tone"];
  bold?: boolean;
  italic?: boolean;
};

export type ExportBlock =
  | { level: number; runs: InlineRun[]; type: "heading" }
  | { runs: InlineRun[]; type: "paragraph" }
  | { items: InlineRun[][]; ordered: boolean; type: "list" }
  | { text: string; type: "code" }
  | { runs: InlineRun[]; type: "quote" }
  | { rows: InlineRun[][][]; type: "table" }
  | { type: "hr" };

export function runsToText(runs: InlineRun[]): string {
  return runs.map((run) => run.text).join("");
}

export function inlineRuns(
  children: MarkdownItToken[] | null | undefined,
  marks: PageMarkAttrs[] = []
): InlineRun[] {
  if (!children) {
    return [];
  }
  const runs: InlineRun[] = [];
  let isBold = false;
  let isItalic = false;
  let currentLink: string | undefined;

  const push = (next: InlineRun) => {
    if (!next.text) {
      return;
    }
    const last = runs.at(-1);
    if (
      last &&
      last.font === next.font &&
      last.tone === next.tone &&
      last.bold === next.bold &&
      last.italic === next.italic &&
      last.link === next.link
    ) {
      last.text += next.text;
      return;
    }
    runs.push(next);
  };

  for (const token of children) {
    if (token.type === "link_open") {
      const href = String(token.attrGet("href") ?? "").trim();
      currentLink = href && /^https?:\/\//i.test(href) ? href : undefined;
      continue;
    }
    if (token.type === "link_close") {
      currentLink = undefined;
      continue;
    }
    if (token.type === "strong_open") {
      isBold = true;
      continue;
    }
    if (token.type === "strong_close") {
      isBold = false;
      continue;
    }
    if (token.type === "em_open") {
      isItalic = true;
      continue;
    }
    if (token.type === "em_close") {
      isItalic = false;
      continue;
    }
    if (token.type === "code_inline") {
      const top = marks.at(-1);
      push({
        bold: isBold,
        font: top?.font ?? null,
        italic: isItalic,
        text: token.content,
        tone: top?.tone ?? null,
      });
    } else if (token.type === "text") {
      for (const segment of takePageMarkSegments(token.content, marks)) {
        push({
          ...segment,
          bold: isBold,
          italic: isItalic,
          ...(currentLink ? { link: currentLink } : {}),
        });
      }
    } else if (token.type === "softbreak" || token.type === "hardbreak") {
      const top = marks.at(-1);
      push({
        bold: isBold,
        font: top?.font ?? null,
        italic: isItalic,
        text: "\n",
        tone: top?.tone ?? null,
      });
    } else if (token.type === "image") {
      const alt = token.content?.trim();
      if (alt) {
        const top = marks.at(-1);
        push({
          bold: isBold,
          font: top?.font ?? null,
          italic: isItalic,
          text: alt,
          tone: top?.tone ?? null,
        });
      }
    } else if (token.children) {
      for (const run of inlineRuns(token.children, marks)) {
        push({
          ...run,
          bold: isBold || run.bold,
          italic: isItalic || run.italic,
        });
      }
    }
  }
  return runs;
}

/** Blocs communs au texte brut et au PDF. Les images deviennent leur texte alternatif. */
export function markdownBlocks(markdown: string): ExportBlock[] {
  const tokens = createMarkdownRenderer().parse(markdown ?? "", {});
  const blocks: ExportBlock[] = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) {
      continue;
    }
    if (token.type === "heading_open") {
      const level = Number.parseInt(token.tag.slice(1), 10) || 1;
      blocks.push({
        level,
        runs: inlineRuns(tokens[i + 1]?.children),
        type: "heading",
      });
      i += 1;
      continue;
    }
    if (token.type === "paragraph_open") {
      blocks.push({
        runs: inlineRuns(tokens[i + 1]?.children),
        type: "paragraph",
      });
      i += 1;
      continue;
    }
    if (token.type === "fence" || token.type === "code_block") {
      blocks.push({
        text: (token.content || "").replace(/\n$/, ""),
        type: "code",
      });
      continue;
    }
    if (token.type === "hr") {
      blocks.push({ type: "hr" });
      continue;
    }
    if (
      token.type === "bullet_list_open" ||
      token.type === "ordered_list_open"
    ) {
      const ordered = token.type === "ordered_list_open";
      const items: InlineRun[][] = [];
      let depth = 1;
      let j = i + 1;
      while (j < tokens.length && depth > 0) {
        const current = tokens[j];
        if (!current) {
          break;
        }
        if (
          current.type === "bullet_list_open" ||
          current.type === "ordered_list_open"
        ) {
          depth += 1;
        } else if (
          current.type === "bullet_list_close" ||
          current.type === "ordered_list_close"
        ) {
          depth -= 1;
        } else if (current.type === "paragraph_open" && depth === 1) {
          items.push(inlineRuns(tokens[j + 1]?.children));
        }
        j += 1;
      }
      blocks.push({ items, ordered, type: "list" });
      i = j - 1;
      continue;
    }
    if (token.type === "blockquote_open") {
      const parts: InlineRun[] = [];
      let depth = 1;
      let j = i + 1;
      while (j < tokens.length && depth > 0) {
        const current = tokens[j];
        if (!current) {
          break;
        }
        if (current.type === "blockquote_open") {
          depth += 1;
        } else if (current.type === "blockquote_close") {
          depth -= 1;
        } else if (current.type === "paragraph_open") {
          if (parts.length > 0) {
            parts.push({ font: null, text: "\n", tone: null });
          }
          parts.push(...inlineRuns(tokens[j + 1]?.children));
        }
        j += 1;
      }
      blocks.push({ runs: parts, type: "quote" });
      i = j - 1;
      continue;
    }
    if (token.type === "table_open") {
      const rows: InlineRun[][][] = [];
      let j = i + 1;
      while (j < tokens.length && tokens[j]?.type !== "table_close") {
        if (tokens[j]?.type === "tr_open") {
          const cells: InlineRun[][] = [];
          let k = j + 1;
          while (k < tokens.length && tokens[k]?.type !== "tr_close") {
            if (
              tokens[k]?.type === "th_open" ||
              tokens[k]?.type === "td_open"
            ) {
              cells.push(inlineRuns(tokens[k + 1]?.children));
            }
            k += 1;
          }
          rows.push(cells);
          j = k;
        }
        j += 1;
      }
      blocks.push({ rows, type: "table" });
      i = j;
    }
  }

  return blocks;
}
