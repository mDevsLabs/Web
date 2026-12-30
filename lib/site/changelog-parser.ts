import MarkdownIt, { type Token } from "markdown-it";
import type {
  ManifestChangelogEntry,
  ManifestRootChangelogVersion,
} from "./content-manifest-types";

/**
 * Parseur pur des journaux de version (Site mAI/mSearch et CHANGELOG.md racine).
 *
 * Isolé de `node:fs` et `next/cache` pour être partagé entre le générateur de
 * manifeste (`scripts/build-site-manifest.ts`) et les lecteurs de repli local.
 */

export function parseProjectChangelog(
  fileContents: string,
  projectName: string,
  color: string,
  bgColor: string
): ManifestChangelogEntry[] {
  if (!fileContents) {
    return [];
  }

  const sections = fileContents.split(/^##+\s+/m).filter(Boolean);
  const entries: ManifestChangelogEntry[] = [];

  for (const section of sections) {
    const lines = section.trim().split("\n");
    const header = lines.shift() || "";

    const versionMatch =
      header.match(/Version\s+([^\s\])]+)/i) || header.match(/^([^\s-]+)/);
    if (!versionMatch) {
      continue;
    }

    const version = versionMatch[1];
    let date = "Inconnu";
    let title = `Mise à jour ${version}`;
    let type = "feature";
    let icon = "Star";

    const dateLineIndex = lines.findIndex((line) =>
      line.includes("Released on")
    );
    if (dateLineIndex !== -1) {
      const dateMatch = lines[dateLineIndex].match(
        /Released on \*\*([^*]+)\*\*/i
      );
      if (dateMatch) {
        date = dateMatch[1];
      }
    }

    const descriptionLines: string[] = [];

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (i === dateLineIndex) {
        continue;
      }

      if (line.startsWith("**Title:**")) {
        title = line.replace("**Title:**", "").trim();
      } else if (line.startsWith("**Type:**")) {
        type = line.replace("**Type:**", "").trim();
      } else if (line.startsWith("**Icon:**")) {
        icon = line.replace("**Icon:**", "").trim();
      } else {
        descriptionLines.push(line);
      }
    }

    entries.push({
      bgColor,
      color,
      date,
      description: descriptionLines.join("\n").trim(),
      icon,
      project: projectName,
      title,
      type,
      version,
    });
  }

  return entries;
}

function texteBrut(jeton: Token): string {
  const enfants = jeton.children ?? [];
  const elements = enfants.filter(
    (enfant) => enfant.type === "text" || enfant.type === "code_inline"
  );
  return (
    elements.length > 0
      ? elements.map((enfant) => enfant.content).join(" ")
      : jeton.content
  ).trim();
}

export function parseRootChangelogVersions(
  markdown: string
): ManifestRootChangelogVersion[] {
  if (!markdown) {
    return [];
  }
  const md = new MarkdownIt({ html: false, linkify: true });
  const jetons = md.parse(markdown, {});
  const sections: Array<{ jetons: Token[]; version: string }> = [];
  let courante: { jetons: Token[]; version: string } | null = null;

  for (let i = 0; i < jetons.length; i += 1) {
    const jeton = jetons[i];
    if (jeton.type === "heading_open" && jeton.tag === "h2") {
      courante = {
        jetons: [],
        version: (jetons[i + 1]?.content ?? "").trim(),
      };
      sections.push(courante);
      i += 2;
      continue;
    }
    if (courante) {
      courante.jetons.push(jeton);
    }
  }

  return sections
    .map((section) => ({
      html: md.renderer.render(section.jetons, md.options, {}),
      text: section.jetons
        .filter((jeton) => jeton.type === "inline")
        .map(texteBrut)
        .filter(Boolean)
        .join(" "),
      version: section.version,
    }))
    .filter((section) => section.html.trim() !== "")
    .map((section, index, toutes) => {
      const duplique = toutes.findIndex(
        (autre) => autre.version === section.version
      );
      return {
        ...section,
        id:
          index === duplique ? section.version : `${section.version}#${index}`,
      };
    });
}
