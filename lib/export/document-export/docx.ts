/**
 * Export DOCX (pur JS via `docx`, importé dynamiquement) depuis du Markdown.
 */

import type { Paragraph, Table, TableCell, TableRow } from "docx";
import type { Token as MarkdownItToken } from "markdown-it";
import {
  docxFontName,
  PAGE_TONE_HEX,
  type PageMarkAttrs,
  takePageMarkSegments,
} from "@/lib/pages/style";
import { createMarkdownRenderer } from "./shared";

/** Bloc de contenu DOCX (paragraphe ou tableau) assemblé depuis le Markdown. */
type DocxBlock = Paragraph | Table;
type Token = MarkdownItToken;

const DOCX_STYLES = {
  codeBackground: "F4F4F5",
  codeFont: "Consolas",
  quoteColor: "52525B",
} as const;

/** Construit les runs inline (gras, italique, code, lien, zone) d'un token parent. */
function buildInlineRuns(
  children: Token[],
  inherited: { bold?: boolean; italic?: boolean; strike?: boolean }
): Record<string, unknown>[] {
  const runs: Record<string, unknown>[] = [];
  const marks: PageMarkAttrs[] = [];

  const walk = (
    tokens: Token[],
    initialStyle: {
      bold?: boolean;
      italic?: boolean;
      strike?: boolean;
      code?: boolean;
    }
  ) => {
    let currentBold = Boolean(initialStyle.bold);
    let currentItalic = Boolean(initialStyle.italic);
    let currentStrike = Boolean(initialStyle.strike);
    const currentCode = Boolean(initialStyle.code);
    let openHref: string | null = null;

    for (const token of tokens) {
      if (token.type === "strong_open") {
        currentBold = true;
        continue;
      }
      if (token.type === "strong_close") {
        currentBold = false;
        continue;
      }
      if (token.type === "em_open") {
        currentItalic = true;
        continue;
      }
      if (token.type === "em_close") {
        currentItalic = false;
        continue;
      }
      if (token.type === "s_open") {
        currentStrike = true;
        continue;
      }
      if (token.type === "s_close") {
        currentStrike = false;
        continue;
      }
      if (token.type === "link_open" && token.attrs) {
        const attr = token.attrs.find(([k]) => k === "href");
        openHref = typeof attr?.[1] === "string" ? attr[1] : "";
        currentItalic = true;
        continue;
      }
      if (token.type === "link_close") {
        currentItalic = Boolean(initialStyle.italic);
        if (openHref) {
          runs.push({ text: ` (${openHref})` });
          openHref = null;
        }
        continue;
      }
      if (token.type === "text" && token.content) {
        for (const segment of takePageMarkSegments(token.content, marks)) {
          if (!segment.text) {
            continue;
          }
          const run: Record<string, unknown> = { text: segment.text };
          if (currentBold) {
            run.bold = true;
          }
          if (currentItalic) {
            run.italics = true;
          }
          if (currentStrike) {
            run.strike = true;
          }
          if (currentCode) {
            run.font = DOCX_STYLES.codeFont;
            run.shading = { fill: DOCX_STYLES.codeBackground };
          } else if (segment.font) {
            run.font = docxFontName(segment.font);
          }
          if (segment.tone) {
            run.color = PAGE_TONE_HEX[segment.tone];
          }
          if (segment.underline) {
            run.underline = {};
          }
          if (segment.size === "small") {
            run.size = 18;
          } else if (segment.size === "large") {
            run.size = 28;
          } else if (segment.size === "huge") {
            run.size = 36;
          }
          runs.push(run);
        }
        continue;
      }
      if (token.type === "code_inline") {
        runs.push({
          font: DOCX_STYLES.codeFont,
          shading: { fill: DOCX_STYLES.codeBackground },
          text: token.content,
        });
        continue;
      }
      if (token.type === "softbreak" || token.type === "hardbreak") {
        runs.push({ break: 1, text: "" });
        continue;
      }
      if (token.children) {
        walk(token.children, {
          bold: currentBold,
          code: currentCode,
          italic: currentItalic,
          strike: currentStrike,
        });
      }
    }
  };

  walk(children, inherited);
  return runs.length > 0 ? runs : [{ text: "" }];
}

/**
 * Convertit un Markdown en DOCX (Uint8Array). Dégradation propre : les
 * éléments non représentables (images, HTML brut déjà échappé en texte)
 * tombent en paragraphe simple ; rien ne casse la conversion.
 */
export async function markdownToDocx(
  markdown: string,
  title?: string
): Promise<Uint8Array> {
  const {
    Document,
    HeadingLevel,
    Packer,
    Paragraph,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = await import("docx");
  const md = createMarkdownRenderer();
  const tokens = md.parse(markdown ?? "", {});

  const blocks: DocxBlock[] = [];
  const headingLevels = [
    HeadingLevel.HEADING_1,
    HeadingLevel.HEADING_2,
    HeadingLevel.HEADING_3,
    HeadingLevel.HEADING_4,
    HeadingLevel.HEADING_5,
    HeadingLevel.HEADING_6,
  ];

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];

    switch (token.type) {
      case "heading_open": {
        const level = Number.parseInt(token.tag.slice(1), 10) || 1;
        const inline = tokens[i + 1];
        blocks.push(
          new Paragraph({
            children: buildInlineRuns(inline?.children ?? [], {}).map(
              (run) => new TextRun(run as never)
            ),
            heading: headingLevels[Math.min(level, 6) - 1],
          })
        );
        i += 1;
        break;
      }
      case "paragraph_open": {
        const inline = tokens[i + 1];
        blocks.push(
          new Paragraph({
            children: buildInlineRuns(inline?.children ?? [], {}).map(
              (run) => new TextRun(run as never)
            ),
          })
        );
        i += 1;
        break;
      }
      case "bullet_list_open":
      case "ordered_list_open": {
        const ordered = token.type === "ordered_list_open";
        let listDepth = 1;
        let itemCounter = 0;
        let j = i + 1;
        while (j < tokens.length) {
          const t = tokens[j];
          if (t.type === "list_item_open") {
            itemCounter += 1;
            let k = j + 1;
            let firstParagraph = true;
            while (k < tokens.length && tokens[k].type !== "list_item_close") {
              if (tokens[k].type === "paragraph_open") {
                const inline = tokens[k + 1];
                const runs = buildInlineRuns(inline?.children ?? [], {}).map(
                  (run) => new TextRun(run as never)
                );
                const prefix =
                  ordered && firstParagraph ? `${itemCounter}. ` : "";
                blocks.push(
                  new Paragraph({
                    bullet:
                      firstParagraph && !ordered
                        ? { level: Math.min(listDepth - 1, 8) }
                        : undefined,
                    children: [
                      ...(prefix ? [new TextRun({ text: prefix })] : []),
                      ...runs,
                    ],
                    indent:
                      ordered && firstParagraph
                        ? { left: 720 * listDepth }
                        : undefined,
                  })
                );
                firstParagraph = false;
                k += 1;
              } else if (tokens[k].type.endsWith("_list_open")) {
                listDepth += 1;
                itemCounter = 0;
              } else if (tokens[k].type.endsWith("_list_close")) {
                listDepth -= 1;
              }
              k += 1;
            }
            j = k;
            continue;
          }
          if (t.type === "bullet_list_open" || t.type === "ordered_list_open") {
            listDepth += 1;
            itemCounter = 0;
          }
          if (
            t.type === "bullet_list_close" ||
            t.type === "ordered_list_close"
          ) {
            listDepth -= 1;
            if (listDepth === 0) {
              break;
            }
          }
          j += 1;
        }
        i = j;
        break;
      }
      case "fence":
      case "code_block": {
        const lines = (token.content || "").replace(/\n$/, "").split("\n");
        for (const line of lines) {
          blocks.push(
            new Paragraph({
              children: [
                new TextRun({
                  font: DOCX_STYLES.codeFont,
                  shading: { fill: DOCX_STYLES.codeBackground },
                  text: line,
                }),
              ],
            })
          );
        }
        break;
      }
      case "blockquote_open": {
        let depth = 1;
        let j = i + 1;
        while (j < tokens.length && depth > 0) {
          if (tokens[j].type === "blockquote_open") {
            depth += 1;
          }
          if (tokens[j].type === "blockquote_close") {
            depth -= 1;
            if (depth === 0) {
              break;
            }
          }
          if (tokens[j].type === "paragraph_open") {
            const inline = tokens[j + 1];
            blocks.push(
              new Paragraph({
                children: buildInlineRuns(inline?.children ?? [], {}).map(
                  (run) => new TextRun(run as never)
                ),
                indent: { left: 720 },
              })
            );
            j += 1;
          }
          j += 1;
        }
        i = j;
        break;
      }
      case "table_open": {
        const rows: TableRow[] = [];
        let j = i + 1;
        while (j < tokens.length && tokens[j].type !== "table_close") {
          if (tokens[j].type === "tr_open") {
            const cells: TableCell[] = [];
            let k = j + 1;
            while (k < tokens.length && tokens[k].type !== "tr_close") {
              if (
                tokens[k].type === "th_open" ||
                tokens[k].type === "td_open"
              ) {
                const inline = tokens[k + 1];
                cells.push(
                  new TableCell({
                    children: [
                      new Paragraph({
                        children: buildInlineRuns(
                          inline?.children ?? [],
                          {}
                        ).map((run) => new TextRun(run as never)),
                      }),
                    ],
                  })
                );
                k += 1;
              }
              k += 1;
            }
            rows.push(new TableRow({ children: cells }));
            j = k;
          }
          j += 1;
        }
        if (rows.length > 0) {
          blocks.push(
            new Table({
              rows,
              width: { size: 100, type: WidthType.PERCENTAGE },
            })
          );
        }
        i = j;
        break;
      }
      case "hr": {
        blocks.push(
          new Paragraph({
            border: { bottom: { color: "D4D4D8", size: 6, style: "single" } },
            children: [],
          })
        );
        break;
      }
      default:
        break;
    }
  }

  if (blocks.length === 0) {
    blocks.push(new Paragraph({ children: [new TextRun("")] }));
  }

  const headingMatch = /^#\s+(.+)$/m.exec(markdown ?? "");
  const docTitle =
    title ?? (headingMatch ? headingMatch[1].trim() : "Document");

  const doc = new Document({
    sections: [
      {
        children: blocks as never,
        properties: {},
      },
    ],
    styles: {
      default: {
        document: {
          run: { font: "Calibri", size: 22 },
        },
      },
    },
    title: docTitle,
  } as never);

  const buffer = await Packer.toBuffer(doc);
  return new Uint8Array(
    buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength
    ) as ArrayBuffer
  );
}
