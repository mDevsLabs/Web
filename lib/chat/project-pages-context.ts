/**
 * Construction du bloc de contexte IA pour les Pages rattachées à un Projet.
 *
 * PUR (aucune IO, testable unitairement) : miroir de `lib/chat/project-files.ts`.
 * Les Pages d'un projet thématique font partie intégrante de ses instructions et
 * de sa base de connaissances partagée :
 * - un manifeste compact liste toutes les Pages disponibles (titre, mots, date) ;
 * - le contenu Markdown des Pages les plus récemment modifiées est injecté sous
 *   un budget de caractères strict (par page et global) afin de préserver la
 *   fenêtre de contexte du modèle ;
 * - dans l'assistant d'une Page donnée, `excludePageId` évite de dupliquer la
 *   page déjà lue par l'outil `lire_page`.
 */

export type ProjectPageLike = {
  content: string;
  id: string;
  title: string;
  updatedAt?: Date | string | null;
  wordCount?: number | null;
};

export type ProjectPagesBudget = {
  maxCharsPerPage: number;
  maxTotalChars: number;
};

export const DEFAULT_PROJECT_PAGES_BUDGET: ProjectPagesBudget = {
  maxCharsPerPage: 6000,
  maxTotalChars: 20_000,
};

export type PlannedProjectPagesInjection = {
  includedIds: string[];
  manifestOnlyIds: string[];
  textBlocks: string[];
  usedChars: number;
};

export function planProjectPagesInjection(
  pages: readonly ProjectPageLike[],
  options?: {
    budget?: ProjectPagesBudget;
    excludePageId?: string | null;
  }
): PlannedProjectPagesInjection {
  const budget = options?.budget ?? DEFAULT_PROJECT_PAGES_BUDGET;
  const excludeId = options?.excludePageId ?? null;
  const eligible = excludeId
    ? pages.filter((p) => p.id !== excludeId)
    : [...pages];

  const includedIds: string[] = [];
  const manifestOnlyIds: string[] = [];
  const textBlocks: string[] = [];
  let usedChars = 0;

  for (const page of eligible) {
    const raw = (page.content ?? "").trim();
    if (!raw) {
      manifestOnlyIds.push(page.id);
      continue;
    }

    let text = raw;
    if (text.length > budget.maxCharsPerPage) {
      text = `${text.slice(0, budget.maxCharsPerPage)}\n[... page tronquée : ${page.title}]`;
    }

    if (usedChars + text.length > budget.maxTotalChars) {
      const remaining = budget.maxTotalChars - usedChars;
      if (remaining < 400) {
        manifestOnlyIds.push(page.id);
        continue;
      }
      text = `${text.slice(0, remaining)}\n[... page tronquée : ${page.title}]`;
      usedChars = budget.maxTotalChars;
      includedIds.push(page.id);
      textBlocks.push(`### ${page.title}\n${text}`);
      continue;
    }

    usedChars += text.length;
    includedIds.push(page.id);
    textBlocks.push(`### ${page.title}\n${text}`);
  }

  return { includedIds, manifestOnlyIds, textBlocks, usedChars };
}

/**
 * Construit le bloc prêt à injecter dans les instructions du projet. Retourne
 * `null` lorsqu'aucune page pertinente n'est rattachée (zéro coût en jetons).
 */
export function buildProjectPagesPromptBlock(params: {
  budget?: ProjectPagesBudget;
  excludePageId?: string | null;
  pages: readonly ProjectPageLike[];
}): string | null {
  const excludeId = params.excludePageId ?? null;
  const eligible = excludeId
    ? params.pages.filter((p) => p.id !== excludeId)
    : [...params.pages];

  if (eligible.length === 0) {
    return null;
  }

  const plan = planProjectPagesInjection(eligible, {
    budget: params.budget,
    excludePageId: null,
  });
  const manifestOnlySet = new Set(plan.manifestOnlyIds);

  const manifestLines = eligible.map((page) => {
    const words =
      typeof page.wordCount === "number" && page.wordCount > 0
        ? ` (${page.wordCount.toLocaleString("fr-FR")} mots)`
        : "";
    const notice = page.content?.trim()
      ? manifestOnlySet.has(page.id)
        ? " — non injectée (budget de contexte projet atteint)"
        : ""
      : " — page vide";
    return `- ${page.title}${words}${notice}`;
  });

  const sections: string[] = [
    [
      `Pages du projet (${eligible.length}) — intégrées aux instructions et au contexte de cet espace :`,
      ...manifestLines,
    ].join("\n"),
  ];

  if (plan.textBlocks.length > 0) {
    sections.push(
      [
        "Contenu des pages du projet (référence thématique sous budget) :",
        ...plan.textBlocks,
      ].join("\n\n")
    );
  }

  return sections.join("\n\n");
}
