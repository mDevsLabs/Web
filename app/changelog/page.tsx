import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import Link from "next/link";
import { parseRootChangelogVersions } from "@/lib/site/changelog-parser";
import { getSiteContentManifest } from "@/lib/site/content-manifest";
import ChangelogView, { type ChangelogVersion } from "./changelog-view";

// Le Markdown versionné reste l'unique source des notes. Au build,
// `scripts/build-site-manifest.ts` précompile déjà les sections rendues
// (échappées sans HTML brut) dans le manifeste statique afin d'éviter toute
// lecture disque et tout parsing MarkdownIt au runtime (Cloudflare Workers
// Free : 0 ms CPU de parsing). Un repli `fs` reste disponible en dev local.
export const metadata: Metadata = {
  description: "Découvrez les nouveautés et corrections de mAI.",
  title: "Notes de version | mAI",
};

async function chargerVersionsChangelog(): Promise<ChangelogVersion[]> {
  const manifest = getSiteContentManifest();
  if (manifest && manifest.rootChangelogVersions.length > 0) {
    return manifest.rootChangelogVersions;
  }
  try {
    const markdown = await readFile(
      path.join(process.cwd(), "CHANGELOG.md"),
      "utf8"
    );
    return parseRootChangelogVersions(markdown);
  } catch {
    return [];
  }
}

export default async function ChangelogPage() {
  "use cache";
  if (!process.env.VITEST) {
    cacheLife("hours");
    cacheTag("changelog");
  }
  const versions = await chargerVersionsChangelog();
  return (
    <main className="min-h-dvh bg-background px-4 py-8 text-foreground sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-3xl">
        <Link
          className="mb-6 inline-flex text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          href="/"
        >
          Retour à mAI
        </Link>
        <header className="mb-8">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Notes de version
          </h1>
          <p className="mt-2 text-muted-foreground">
            L&apos;historique des évolutions de mAI : nouveautés, améliorations
            et corrections, publication après publication.
          </p>
        </header>
        <ChangelogView versions={versions} />
      </div>
    </main>
  );
}
