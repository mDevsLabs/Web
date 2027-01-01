/**
 * Exports HTML autonome et texte brut depuis du Markdown.
 */

import { revealPageMarks } from "@/lib/pages/style";
import { createMarkdownRenderer, markdownBlocks, runsToText } from "./shared";

/**
 * Produit un document HTML complet et autonome : le corps est le rendu
 * markdown-it (HTML brut échappé grâce à html:false), l'enveloppe ajoute
 * l'encodage, un titre dérivé du premier heading et un style minimal lisible.
 */
export function markdownToHtml(markdown: string, title?: string): string {
  const md = createMarkdownRenderer();
  const body = revealPageMarks(md.render(markdown ?? ""));

  const headingMatch = /^#\s+(.+)$/m.exec(markdown ?? "");
  const derivedTitle = (
    title ?? (headingMatch ? headingMatch[1].trim() : "Document")
  )
    // Le titre est interpolé dans du HTML : échappement explicite.
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${derivedTitle}</title>
<style>
  :root { color-scheme: light dark; }
  body {
    margin: 0 auto;
    max-width: 50rem;
    padding: 3rem 1.5rem;
    font: 16px/1.7 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto,
      "Helvetica Neue", Arial, sans-serif;
    color: #1a1a1a;
    background: #ffffff;
  }
  pre {
    background: #f4f4f5;
    border: 1px solid #e4e4e7;
    border-radius: 8px;
    overflow-x: auto;
    padding: 1rem;
  }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; }
  p > code, li > code { background: #f4f4f5; border-radius: 4px; padding: 0.1em 0.35em; }
  blockquote { border-left: 4px solid #d4d4d8; color: #52525b; margin-left: 0; padding-left: 1rem; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #d4d4d8; padding: 0.5rem 0.75rem; text-align: left; }
  img { max-width: 100%; }
  @media (prefers-color-scheme: dark) {
    body { background: #101012; color: #e7e7ea; }
    pre, p > code, li > code { background: #1c1c1f; border-color: #2e2e33; }
    blockquote { border-color: #3f3f46; color: #a1a1aa; }
    th, td { border-color: #3f3f46; }
  }
</style>
</head>
<body>
${body.trimEnd()}
</body>
</html>
`;
}

export function markdownToText(markdown: string): string {
  const lines: string[] = [];
  for (const block of markdownBlocks(markdown)) {
    if (block.type === "heading") {
      lines.push(runsToText(block.runs), "");
    } else if (block.type === "paragraph" || block.type === "quote") {
      lines.push(runsToText(block.runs), "");
    } else if (block.type === "code") {
      lines.push(block.text, "");
    } else if (block.type === "list") {
      block.items.forEach((item, index) => {
        lines.push(
          `${block.ordered ? `${index + 1}. ` : "• "}${runsToText(item)}`
        );
      });
      lines.push("");
    } else if (block.type === "table") {
      for (const row of block.rows) {
        lines.push(row.map((cell) => runsToText(cell)).join(" | "));
      }
      lines.push("");
    } else if (block.type === "hr") {
      lines.push("---", "");
    }
  }
  return lines.join("\n").trim();
}
