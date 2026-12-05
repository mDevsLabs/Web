import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { slugifyHeading } from "@/lib/site/markdown-headings";

// Ancres du sommaire des actualités.
//
// `react-markdown` ne pose aucun `id` sur les titres : les liens `#…` du
// sommaire ne menaient nulle part, et rien ne le signalait. Ce test rejoue la
// convention de slug sur TOUS les articles et refuse une cible absente.

const NEWS_DIR = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "apps",
  "site",
  "docs",
  "news"
);

/** Retire le balisage inline d'un titre (`**`, `` ` ``, liens, images, HTML). */
function stripInline(value: string): string {
  return value
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/[`*_]/g, "");
}

function articleSlugs(): string[] {
  if (!existsSync(NEWS_DIR)) return [];
  return readdirSync(NEWS_DIR)
    .filter((entry) => {
      const full = path.join(NEWS_DIR, entry);
      return (
        statSync(full).isDirectory() && existsSync(path.join(full, "index.md"))
      );
    })
    .sort();
}

describe("Ancres des actualités", () => {
  const slugs = articleSlugs();

  it("trouve au moins l'article BlackWorld 2.0", () => {
    expect(slugs).toContain("blackworld-2");
  });

  it.each(slugs)("chaque lien #… de %s vise un titre existant", (slug) => {
    const markdown = readFileSync(
      path.join(NEWS_DIR, slug, "index.md"),
      "utf8"
    );

    const headingIds = new Set(
      markdown
        .split("\n")
        .map((line) => line.match(/^#{1,6}\s+(.+?)\s*$/)?.[1])
        .filter((heading): heading is string => Boolean(heading))
        .map((heading) => slugifyHeading(stripInline(heading)))
    );

    const anchors = [...markdown.matchAll(/\]\(#([^)\s]+)\)/g)].map((match) =>
      decodeURIComponent(match[1])
    );

    const missing = [...new Set(anchors)].filter(
      (anchor) => !headingIds.has(anchor)
    );

    expect({ article: slug, missing }).toEqual({ article: slug, missing: [] });
  });

  it("reproduit la convention du sommaire (« 1 000 × 1 000 »)", () => {
    expect(
      slugifyHeading("Blackowl, une métropole étendue à 1 700 × 1 700 m")
    ).toBe("blackowl-une-metropole-etendue-a-1-700--1-700-m");
    expect(slugifyHeading("Véhicules, du garage au trafic aérien")).toBe(
      "vehicules-du-garage-au-trafic-aerien"
    );
  });
});
