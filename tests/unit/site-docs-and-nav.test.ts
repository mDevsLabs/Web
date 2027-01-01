import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { navLinks } from "@/components/site/navbar/navigation-config";
import { getAllDocs } from "@/lib/site/docs";
import { getSearchIndex } from "@/lib/site/search-index";

describe("Documentation du site, menu Plus et index de recherche", () => {
  it("contient les guides essentiels (forfaits, installation, modèles, support, Tools) dans lib/content/documentation", () => {
    const docsDir = path.resolve(process.cwd(), "lib/content/documentation");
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

  it("préserve le positionnement sticky de la barre latérale de Documentation (site.css sans overflow-x: hidden)", () => {
    const siteCss = fs.readFileSync(
      path.resolve(process.cwd(), "components/site/site.css"),
      "utf8"
    );
    expect(siteCss).not.toMatch(/\.site-root\s*\{[^}]*overflow-x:\s*hidden/);
    expect(siteCss).toMatch(/\.site-root\s*\{[^}]*overflow-x:\s*clip/);

    const docsClient = fs.readFileSync(
      path.resolve(process.cwd(), "app/(site)/site/docs/DocsClient.tsx"),
      "utf8"
    );
    expect(docsClient).toContain("items-start");
    expect(docsClient).toContain("lg:sticky");
  });

  it("élargit Actualités et Documentation, aligne partage/commentaires et maintient le sommaire sticky", () => {
    const siteLayout = fs.readFileSync(
      path.resolve(process.cwd(), "app/(site)/site/layout.tsx"),
      "utf8"
    );
    expect(siteLayout).toContain("max-w-[90rem] 2xl:max-w-[100rem]");

    const newsClient = fs.readFileSync(
      path.resolve(process.cwd(), "app/(site)/site/news/NewsClient.tsx"),
      "utf8"
    );
    expect(newsClient).not.toContain("max-w-6xl");

    const articlePage = fs.readFileSync(
      path.resolve(process.cwd(), "app/(site)/site/news/[slug]/page.tsx"),
      "utf8"
    );
    expect(articlePage).not.toContain("max-w-6xl");
    expect(articlePage).not.toContain("max-w-3xl");
    expect(articlePage).toContain("lg:sticky");
    expect(articlePage).toContain(
      "lg:top-[calc(env(safe-area-inset-top,0px)+7.5rem)]"
    );
    expect(articlePage).toContain(
      "lg:max-h-[calc(100dvh-env(safe-area-inset-top,0px)-8.5rem)]"
    );
    // Partage et commentaires doivent rester dans la colonne de l'article
    // pour rester alignés et laisser la barre latérale sticky jusqu'en bas.
    const articleCloseIdx = articlePage.indexOf("</article>");
    const shareIdx = articlePage.indexOf("<ShareButtons");
    const commentsIdx = articlePage.indexOf("<CommentSection");
    const columnCloseIdx = articlePage.lastIndexOf("</div>\n      </div>");
    expect(articleCloseIdx).toBeGreaterThan(0);
    expect(shareIdx).toBeGreaterThan(articleCloseIdx);
    expect(commentsIdx).toBeGreaterThan(shareIdx);
    expect(columnCloseIdx).toBeGreaterThan(commentsIdx);

    const articleToc = fs.readFileSync(
      path.resolve(process.cwd(), "components/site/news/article-toc.tsx"),
      "utf8"
    );
    expect(articleToc).toContain("overflow-y-auto");
  });

  it("remplace l'icône et le lien Twitter par X (XBrandIcon) dans les actualités et la communauté", () => {
    const articleClient = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "app/(site)/site/news/[slug]/ArticleClient.tsx"
      ),
      "utf8"
    );
    expect(articleClient).toContain("XBrandIcon");
    expect(articleClient).not.toContain("TwitterIcon");
    expect(articleClient).toContain("https://x.com/intent/tweet");
    expect(articleClient).not.toContain("twitter.com/intent/tweet");
    expect(articleClient).not.toContain("Twitter/X");

    const communitySection = fs.readFileSync(
      path.resolve(process.cwd(), "components/site/home/community-section.tsx"),
      "utf8"
    );
    expect(communitySection).toContain("XBrandIcon");
    expect(communitySection).not.toContain("TwitterIcon");
  });
});
