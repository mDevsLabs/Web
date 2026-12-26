/**
 * Sommaire des articles du Site — extrait les titres `h2` et `h3` du Markdown.
 *
 * Les ancres utilisent la même convention que `headingIdFromChildren`
 * (`lib/site/markdown-headings.ts`) pour que les liens du sommaire mènent
 * réellement aux titres rendus par `react-markdown`.
 */

import { slugifyHeading } from "./markdown-headings";

export type ArticleHeading = {
  id: string;
  level: 2 | 3;
  text: string;
};

function cleanHeadingText(raw: string): string {
  return raw
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .trim();
}

export function extractArticleHeadings(markdown: string): ArticleHeading[] {
  const headings: ArticleHeading[] = [];
  let inFence = false;

  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const match = /^(#{2,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) continue;

    const text = cleanHeadingText(match[2]);
    if (!text) continue;

    headings.push({
      id: slugifyHeading(text),
      level: match[1].length === 2 ? 2 : 3,
      text,
    });
  }

  return headings;
}
