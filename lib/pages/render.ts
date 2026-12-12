// Rendu Markdown des pages publiques.
//
// Même moteur et mêmes garanties que l'export HTML : `html: false` échappe
// tout HTML brut, les marques et formes de page sont ensuite révélées par les
// helpers du design system. Aucun contenu du chat ni métadonnée du compte
// n'entre dans cette chaîne.

import MarkdownIt, { type MarkdownIt as MarkdownItInstance } from "markdown-it";
import { revealPageMarks } from "@/lib/pages/style";

let renderer: MarkdownItInstance | null = null;

function getRenderer(): MarkdownItInstance {
  renderer ??= new MarkdownIt({
    html: false,
    linkify: true,
    typographer: false,
  });
  return renderer;
}

/** Corps HTML d'une page partagée, sans enveloppe de document. */
export function renderPageMarkdown(markdown: string): string {
  return revealPageMarks(getRenderer().render(markdown ?? ""));
}
