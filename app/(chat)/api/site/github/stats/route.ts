import { type NextRequest, NextResponse } from "next/server";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import {
  type GithubStats,
  type GithubWidget,
  normaliserRepoPublicAutorise,
  normaliserStats,
  REPO_PUBLIC,
} from "@/lib/site/github-data";
import { EN_TETES_CACHE_RESPONSE, lireGithub } from "@/lib/site/github-fetch";

/**
 * GET /api/site/github/stats?repo={organisation}/{nom}
 *
 * Deux lectures amont pour un seul affichage : les étoiles ET la dernière
 * version. Le composant qui les appelait séparément depuis le navigateur
 * affichait « 0 Stars » après un échec — le zéro était sa valeur d'initialisation,
 * pas une mesure. Ici l'échec rend `data: null`, et le composant ne rend plus rien.
 */
export async function GET(req: NextRequest) {
  const limited = await enforceApiRateLimit({
    action: "github_proxy",
    request: req,
  });
  if (limited) {
    return limited;
  }

  const repo = req.nextUrl.searchParams.get("repo") ?? "";
  if (!REPO_PUBLIC.test(repo)) {
    return NextResponse.json<GithubWidget<GithubStats>>(
      {
        data: null,
        error: "Dépôt invalide : attendu « organisation/nom ».",
        source: "indisponible",
        stale: false,
        updatedAt: new Date().toISOString(),
      },
      { status: 400 }
    );
  }

  const repoCanonique = normaliserRepoPublicAutorise(repo);
  if (!repoCanonique) {
    return NextResponse.json<GithubWidget<GithubStats>>(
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

  const base = `https://api.github.com/repos/${repoCanonique}`;
  const widget = await lireGithub<GithubStats>(
    `stats:${repoCanonique}`,
    [base, `${base}/releases/latest`],
    ([brutDepot, brutVersion]) => normaliserStats(brutDepot, brutVersion)
  );

  return NextResponse.json(widget, { headers: EN_TETES_CACHE_RESPONSE });
}
