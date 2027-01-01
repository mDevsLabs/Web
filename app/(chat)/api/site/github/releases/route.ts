import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import {
  filtrerCatalogueReleases,
  type GithubReleaseCatalog,
  type GithubReleases,
  type GithubWidget,
  normaliserRepoPublicAutorise,
  normaliserVersions,
  REPO_PUBLIC,
} from "@/lib/site/github-data";
import {
  EN_TETES_CACHE_RESPONSE,
  lireGithub,
  lireGithubCatalogue,
} from "@/lib/site/github-fetch";

const querySchema = z.object({
  channel: z.enum(["stable", "beta"]).optional(),
  mode: z.enum(["latest", "catalog"]).optional(),
  pre: z.enum(["true", "false"]).optional(),
  q: z.string().max(100).optional(),
  repo: z.string().regex(REPO_PUBLIC),
});

/**
 * GET /api/site/github/releases?repo={organisation}/{nom}[&pre=true]
 * GET /api/site/github/releases?repo={organisation}/{nom}&mode=catalog[&channel=stable|beta][&q=...]
 *
 * En mode catalogue, la liste brute des 100 dernières releases est mise en cache
 * une seule fois par dépôt puis filtrée en mémoire pour économiser le quota
 * GitHub anonyme (60 requêtes/heure par IP).
 */
export async function GET(req: NextRequest) {
  const limited = await enforceApiRateLimit({
    action: "github_proxy",
    request: req,
  });
  if (limited) {
    return limited;
  }

  const parsed = querySchema.safeParse({
    channel: req.nextUrl.searchParams.get("channel") ?? undefined,
    mode: req.nextUrl.searchParams.get("mode") ?? undefined,
    pre: req.nextUrl.searchParams.get("pre") ?? undefined,
    q: req.nextUrl.searchParams.get("q") ?? undefined,
    repo: req.nextUrl.searchParams.get("repo") ?? "",
  });

  if (!parsed.success) {
    return NextResponse.json<GithubWidget<GithubReleases>>(
      {
        data: null,
        error: "Paramètres invalides : dépôt attendu « organisation/nom ».",
        source: "indisponible",
        stale: false,
        updatedAt: new Date().toISOString(),
      },
      { status: 400 }
    );
  }

  const { channel, mode, pre, q, repo } = parsed.data;
  const repoCanonique = normaliserRepoPublicAutorise(repo);
  if (!repoCanonique) {
    return NextResponse.json<GithubWidget<GithubReleases>>(
      {
        data: null,
        error: "Dépôt non autorisé.",
        source: "indisponible",
        stale: false,
        updatedAt: new Date().toISOString(),
      },
      { status: 403 }
    );
  }

  if (mode === "catalog") {
    const widget = await lireGithubCatalogue(repoCanonique);
    const data: GithubReleaseCatalog | null = widget.data
      ? filtrerCatalogueReleases(widget.data, { channel, query: q })
      : null;
    return NextResponse.json<GithubWidget<GithubReleaseCatalog>>(
      { ...widget, data },
      { headers: EN_TETES_CACHE_RESPONSE }
    );
  }

  const avecPreversion = pre === "true";
  const base = `https://api.github.com/repos/${repoCanonique}`;
  const widget = await lireGithub<GithubReleases>(
    `releases:${repoCanonique}:${avecPreversion ? "pre" : "sans-pre"}`,
    avecPreversion
      ? [`${base}/releases/latest`, `${base}/releases`]
      : [`${base}/releases/latest`],
    ([brutLatest, brutListe]) => normaliserVersions(brutLatest, brutListe)
  );

  return NextResponse.json(widget, { headers: EN_TETES_CACHE_RESPONSE });
}
