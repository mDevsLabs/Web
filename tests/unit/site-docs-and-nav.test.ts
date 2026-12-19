import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { navLinks } from "@/components/site/navbar/navigation-config";
import { getAllDocs } from "@/lib/site/docs";
import { getSearchIndex } from "@/lib/site/search-index";

describe("Documentation du site, menu Plus et index de recherche", () => {
  it("contient les guides essentiels (forfaits, installation, modèles, support, mAI Code) dans content/site-docs/documentation", () => {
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
      "mai-code-et-extensions",
      "architecture-ecosysteme",
    ];

    const docs = getAllDocs();
    const slugs = new Set(docs.map((doc) => doc.slug));
    for (const slug of expectedSlugs) {
      expect(slugs.has(slug)).toBe(true);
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
