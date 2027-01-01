import type {
  CandidateSource,
  DeepResearchOriginKind,
  ReliabilityBreakdown,
} from "./types";

/**
 * Score de fiabilité explicable des sources Deep Research (DR-3).
 * Aucun score opaque : chaque critère (type, fraîcheur, recoupement, lecture)
 * est retourné et affiché dans l'interface.
 */

const OFFICIAL_DOMAIN_RE =
  /\.(gov|gouv\.fr|edu|ac\.[a-z]{2}|europa\.eu|who\.int|oecd\.org|un\.org)$/i;
const REFERENCE_DOMAIN_RE =
  /(wikipedia\.org|arxiv\.org|nature\.com|science\.org|ieee\.org|acm\.org|developer\.mozilla\.org|docs\.)/i;

function baseTypeScore(
  originKind: DeepResearchOriginKind,
  url: string | null
): { reason: string; score: number } {
  if (originKind === "arxiv" || originKind === "wikipedia") {
    return {
      reason:
        originKind === "arxiv"
          ? "Prépublication scientifique (arXiv)"
          : "Encyclopédie de référence (Wikipédia)",
      score: 0.72,
    };
  }
  if (
    originKind === "file" ||
    originKind === "project" ||
    originKind === "library" ||
    originKind === "github" ||
    originKind === "google" ||
    originKind === "notion" ||
    originKind === "vercel" ||
    originKind === "custom_plugin"
  ) {
    return {
      reason: "Source personnelle de votre espace",
      score: 0.78,
    };
  }
  if (url) {
    try {
      const host = new URL(url).hostname;
      if (OFFICIAL_DOMAIN_RE.test(host)) {
        return { reason: "Source institutionnelle ou académique", score: 0.85 };
      }
      if (REFERENCE_DOMAIN_RE.test(host)) {
        return { reason: "Documentation ou référence reconnue", score: 0.76 };
      }
    } catch {
      // Ignore une URL malformée.
    }
  }
  return { reason: "Source web générale", score: 0.55 };
}

function freshnessScore(publishedAt: string | null): number {
  if (!publishedAt) {
    return 0.5;
  }
  const ts = Date.parse(publishedAt);
  if (!Number.isFinite(ts)) {
    return 0.5;
  }
  const ageDays = Math.max(0, (Date.now() - ts) / (24 * 60 * 60 * 1000));
  if (ageDays <= 30) return 1;
  if (ageDays <= 180) return 0.85;
  if (ageDays <= 365) return 0.7;
  if (ageDays <= 365 * 3) return 0.5;
  return 0.35;
}

export function scoreSourceReliability(params: {
  corroborationCount?: number;
  source: CandidateSource;
}): { breakdown: ReliabilityBreakdown; score: number } {
  const type = baseTypeScore(params.source.originKind, params.source.url);
  const fresh = freshnessScore(params.source.publishedAt);
  const corroborationBonus = Math.min(
    0.15,
    Math.max(0, (params.corroborationCount ?? 0) * 0.05)
  );
  const fetchPenalty = params.source.fetchedOk ? 0 : 0.25;

  const raw =
    type.score * 0.65 +
    fresh * 0.2 +
    0.15 * (params.source.fetchedOk ? 1 : 0) +
    corroborationBonus -
    fetchPenalty;
  const score = Math.round(Math.max(0.05, Math.min(1, raw)) * 100) / 100;
  const label: ReliabilityBreakdown["label"] =
    score >= 0.75 ? "Élevée" : score >= 0.5 ? "Moyenne" : "Limitée";

  return {
    breakdown: {
      corroborationBonus: Math.round(corroborationBonus * 100) / 100,
      fetchPenalty,
      freshnessScore: fresh,
      label,
      reason: params.source.fetchedOk
        ? type.reason
        : `${type.reason} (lecture incomplète)`,
      sourceTypeScore: type.score,
    },
    score,
  };
}
