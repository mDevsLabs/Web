import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { navLinks } from "@/components/site/navbar/navigation-config";
import { getAllDocs } from "@/lib/site/docs";
import { getSearchIndex } from "@/lib/site/search-index";

describe("Documentation du site, menu Plus et index de recherche", () => {
  it("contient les guides essentiels (forfaits, installation, modèles, support, Tools) dans content/site-docs/documentation", () => {
    const docsDir = path.resolve(
      process.cwd(),
      "content/site-docs/documentation"
    );
    expect(fs.existsSync(docsDir)).toBe(true);

    const expectedSlugs = [
      "forfaits-et-quotas",
      "installation-et-applications",
      "modeles-et-api",
      "support-et-depannage",
      "mai-tools-et-integrations",
      "architecture-ecosysteme",
      "cli-et-controle-distant",
      "connecteurs-plugins",
      "deep-research",
      "image-generation",
      "projets-bibliotheque-et-pages",
      "agents-skills-et-commandes",
      "vibe-et-stories",
      "compte-securite-et-donnees",
    ];

    const docs = getAllDocs();
    const slugs = new Set(docs.map((doc) => doc.slug));
    for (const slug of expectedSlugs) {
      expect(slugs.has(slug), slug).toBe(true);
    }

    // Aucun article API désactivé ne doit subsister
    for (const removedSlug of [
      "1-introduction",
      "2-authentification",
      "6-erreurs-et-limites",
    ]) {
      expect(slugs.has(removedSlug), removedSlug).toBe(false);
    }
    expect(docs.some((doc) => doc.category === "API")).toBe(false);

    // Tous les documents ont un frontmatter complet (aucun titre brut égal au slug ni catégorie Général par défaut)
    for (const doc of docs) {
      expect(doc.category, doc.slug).not.toBe("Général");
      expect(doc.order, doc.slug).not.toBe(999);
      const basename = doc.slug.split("/").at(-1) ?? doc.slug;
      expect(doc.title, doc.slug).not.toBe(basename);
    }
  });

  it("expose Documentation (/docs) dans le menu Plus de la navigation", () => {
    const plusMenu = navLinks.find((item) => item.name === "Plus");
    expect(plusMenu).toBeDefined();
    expect(
      plusMenu?.subitems?.some(
        (sub) => sub.href === "/docs" && sub.name === "Documentation"
      )
    ).toBe(true);
  });

  it("indexe les pages et fiches de documentation dans la recherche du site", () => {
    const index = getSearchIndex();
    const docPage = index.find(
      (entry) => entry.type === "page" && entry.href === "/docs"
    );
    expect(docPage).toBeDefined();

    const docEntries = index.filter((entry) => entry.type === "doc");
    expect(docEntries.length).toBeGreaterThanOrEqual(6);
    expect(
      docEntries.some((entry) =>
        entry.href.includes("/docs?doc=forfaits-et-quotas")
      )
    ).toBe(true);
  });
});
