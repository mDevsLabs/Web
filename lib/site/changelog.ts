import fs from "node:fs";
import path from "node:path";
import { cacheLife, cacheTag } from "next/cache";
import { parseProjectChangelog } from "@/lib/site/changelog-parser";
import { getSiteContentManifest } from "@/lib/site/content-manifest";

export type ChangelogEntry = {
  version: string;
  date: string;
  title: string;
  type: string;
  icon: string;
  color: string;
  bgColor: string;
  project: string;
  description: string;
};

export type ChangelogsByProject = {
  mAI: ChangelogEntry[];
  mSearch: ChangelogEntry[];
  mAIRaw?: string;
  mSearchRaw?: string;
};

/**
 * Contenu figé au premier rendu du processus.
 *
 * Les changelogs sont précompilés au build dans
 * `lib/site/content-manifest.generated.json` afin d'éviter toute lecture
 * disque et tout parsing synchrone à l'exécution (compatible Cloudflare
 * Workers). Un repli `fs` reste disponible si `MAI_SITE_LIVE_FS_SCAN=1`.
 */
let cachedChangelogs: ChangelogsByProject | null = null;

export function getChangelogs(): ChangelogsByProject {
  if (cachedChangelogs) {
    return cachedChangelogs;
  }

  const manifest = getSiteContentManifest();
  if (
    manifest &&
    (manifest.changelogs.mAI.length > 0 ||
      manifest.changelogs.mSearch.length > 0)
  ) {
    cachedChangelogs = manifest.changelogs;
    return cachedChangelogs;
  }

  const readRaw = (folder: string): string => {
    try {
      const filePath = path.join(
        process.cwd(),
        `lib/content/site/${folder}/changelog/CHANGELOG.md`
      );
      return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
    } catch {
      return "";
    }
  };

  const mAIRaw = readRaw("mai");
  const mSearchRaw = readRaw("msearch");

  cachedChangelogs = {
    mAI: parseProjectChangelog(
      mAIRaw,
      "mAI",
      "text-purple-600",
      "bg-purple-50"
    ),
    mAIRaw,
    mSearch: parseProjectChangelog(
      mSearchRaw,
      "mSearch",
      "text-blue-600",
      "bg-blue-50"
    ),
    mSearchRaw,
  };
  return cachedChangelogs;
}

/** Variante mise en cache Next `"use cache"` (profil `hours`, tag `changelog`). */
export async function getCachedChangelogs(): Promise<ChangelogsByProject> {
  "use cache";
  if (!process.env.VITEST) {
    cacheLife("hours");
    cacheTag("changelog");
  }
  return getChangelogs();
}
