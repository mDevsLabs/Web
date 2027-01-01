import "server-only";

import { getTierQuotaLabels } from "@/lib/plans/quota-labels";
import { TIER_KEYS, TIER_LIMITS } from "@/lib/plans/tier-limits";
import { getAppVersion } from "@/lib/site/app-version";
import { getChangelogs } from "@/lib/site/changelog";
import { getAllDocs } from "@/lib/site/docs";
import { DESKTOP_APP, getDesktopPlatforms } from "@/lib/site/downloads-data";
import { maiModelsList } from "@/lib/site/mai-models";
import { modelsData } from "@/lib/site/models-data";
import { getNewsArticle, getNewsArticles } from "@/lib/site/news";
import { PLAN_PRICING_SPECS } from "@/lib/site/pricing-checkout";
import { getSearchIndex } from "@/lib/site/search-index";
import {
  COMMUNITY_LINKS,
  MODEL_SERIES,
  SITE_BRAND,
  SITE_LABELS,
} from "@/lib/site/site-config";
import { SUPPORT_FAQS, SUPPORT_GUIDES } from "@/lib/site/support-content";
import { getSupportStatus } from "@/lib/site/support-status";

/**
 * Contexte maximal et outils lecture seule de mAI Assistant sur `/site`.
 *
 * Toutes les données proviennent des sources de vérité locales de `/site`.
 * Aucune donnée personnelle ni aucune table de conversation n'est lue ou écrite.
 */

const GIB = 1024 * 1024 * 1024;

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function getSitePricingSummary() {
  return TIER_KEYS.map((key) => {
    const spec = PLAN_PRICING_SPECS[key];
    const limits = TIER_LIMITS[key];
    const quotaLabels = getTierQuotaLabels(key);
    return {
      agents: limits.agents === null ? "Illimités" : `${limits.agents} agents`,
      audioQuotaLabel: quotaLabels.speech,
      chatQuotaLabel: quotaLabels.chat,
      cloudStorage: `${Math.round(limits.storageBytes / GIB)} Go`,
      dailyImages: `${limits.imagesPerDay} images / jour`,
      id: key,
      mayAccess:
        key === "free"
          ? "Non incluse (réservée à Plus, Pro et Max)"
          : `Incluse (forfait ${spec.name})`,
      name: spec.name,
      priceEur: spec.eurLabel,
      priceUsd: spec.usdLabel,
      searchResultsPerSource: limits.searchResults,
    };
  });
}

export function getSiteNewsSummary(query?: string, limit = 10) {
  const articles = getNewsArticles();
  const q = query ? normalize(query.trim()) : "";
  const filtered = q
    ? articles.filter((a) =>
        normalize(
          `${a.title} ${a.description} ${a.category ?? ""} ${a.label ?? ""}`
        ).includes(q)
      )
    : articles;

  return filtered.slice(0, limit).map((a) => ({
    category: a.category ?? a.label ?? null,
    date: a.date,
    description: a.description,
    href: `/site/news/${a.slug}`,
    slug: a.slug,
    title: a.title,
  }));
}

export function getSiteModelsSummary(query?: string) {
  const q = query ? normalize(query.trim()) : "";
  const all = modelsData.filter((m) =>
    q
      ? normalize(`${m.name} ${m.id} ${m.tagline} ${m.badge}`).includes(q)
      : true
  );
  return {
    apiModelsCount: maiModelsList.length,
    models: all.slice(0, 24).map((m) => ({
      badge: m.badge,
      cloud: Boolean(m.cloud),
      cloudAccess: m.cloudAccess ?? null,
      context: m.context,
      href: `/site/models/${m.id}`,
      id: m.id,
      name: m.name,
      releaseDate: m.releaseDate,
      tagline: m.tagline,
      vision: m.vision,
    })),
    series: MODEL_SERIES.map((s) => ({
      description: s.description,
      id: s.id,
      label: s.label,
    })),
  };
}

export function getSiteDocsSummary(query?: string, limit = 12) {
  const docs = getAllDocs();
  const q = query ? normalize(query.trim()) : "";
  const filtered = q
    ? docs.filter((d) =>
        normalize(
          `${d.title} ${d.description} ${d.category} ${d.slug}`
        ).includes(q)
      )
    : docs;

  return filtered.slice(0, limit).map((d) => ({
    category: d.category,
    description: d.description,
    excerpt: d.content.slice(0, 500),
    href: `/site/docs?slug=${encodeURIComponent(d.slug)}`,
    slug: d.slug,
    title: d.title,
  }));
}

export function getSiteDownloadsSummary() {
  const version = getAppVersion();
  const platforms = getDesktopPlatforms();
  return {
    app: DESKTOP_APP.name,
    channels: ["stable", "beta"],
    cli: {
      curlCommand:
        "curl -fsSL https://mai-officiel.vercel.app/install.sh | bash",
      curlDesktopCommand:
        "curl -fsSL https://mai-officiel.vercel.app/install.sh | bash -s -- --desktop",
      npmCommand: "npm install -g @mdevs/cli",
      npxCommand: "npx @mdevs/cli --version",
      version,
    },
    description: DESKTOP_APP.description,
    href: "/site/downloads",
    platforms: platforms.map((p) => ({
      assets: p.assets.map((a) => ({
        fileName: a.fileName,
        label: a.label,
        note: a.note,
      })),
      id: p.id,
      label: p.label,
    })),
    version,
  };
}

export function searchSiteEntries(query: string, limit = 10) {
  const index = getSearchIndex();
  const q = normalize(query.trim());
  if (!q) {
    return index.slice(0, limit);
  }
  const tokens = q.split(/\s+/).filter(Boolean);
  const scored = index
    .map((entry) => {
      const hay = normalize(
        `${entry.title} ${entry.description ?? ""} ${entry.href}`
      );
      let score = 0;
      for (const token of tokens) {
        if (normalize(entry.title).includes(token)) score += 4;
        else if (hay.includes(token)) score += 1;
      }
      return { entry, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return scored.map((s) => s.entry);
}

export async function readSitePageContent(pathOrSlug: string) {
  const raw =
    pathOrSlug
      .trim()
      .toLowerCase()
      .replace(/^\/site/, "") || "/";
  if (raw === "/" || raw.includes("accueil") || raw.includes("home")) {
    return {
      content: {
        brand: SITE_BRAND,
        community: COMMUNITY_LINKS.map((l) => ({
          href: l.href,
          label: l.name,
        })),
        highlights: [
          "Chat IA multi-modèles",
          "May (assistante personnelle continue sur Plus, Pro, Max)",
          "mAI Search (recherche web, images, vidéos, actualités, Wikipédia, GitHub, arXiv)",
          "Pages (éditeur Markdown collaboratif avec assistant d'édition)",
          "Agents autonomes, Skills, Plugins et connecteurs",
          "Génération d'images et synthèse vocale",
          "Quizzly (apprentissage et quiz)",
          "Vibe (réseau social intégré)",
        ],
        navigation: SITE_LABELS,
      },
      page: "Accueil (/site)",
    };
  }
  if (raw.startsWith("/pricing") || raw.includes("tarif")) {
    return {
      content: getSitePricingSummary(),
      page: "Tarifs (/site/pricing)",
    };
  }
  if (raw.startsWith("/news/")) {
    const slug = raw.replace(/^\/news\//, "").split(/[?#]/)[0];
    const article = getNewsArticle(slug);
    if (!article) {
      return {
        available: getSiteNewsSummary(undefined, 8),
        error: `Article « ${slug} » introuvable.`,
        page: raw,
      };
    }
    return {
      content: {
        body: article.content.slice(0, 4500),
        category: article.category ?? article.label ?? null,
        date: article.date,
        description: article.description,
        title: article.title,
      },
      page: `Article : ${article.title}`,
    };
  }
  if (raw.startsWith("/news") || raw.includes("actualit")) {
    return {
      content: getSiteNewsSummary(undefined, 15),
      page: "Actualités (/site/news)",
    };
  }
  if (raw.startsWith("/models") || raw.includes("model")) {
    return {
      content: getSiteModelsSummary(),
      page: "Modèles (/site/models)",
    };
  }
  if (raw.startsWith("/downloads") || raw.includes("telecharg")) {
    return {
      content: getSiteDownloadsSummary(),
      page: "Téléchargements (/site/downloads)",
    };
  }
  if (raw.startsWith("/docs") || raw.includes("doc")) {
    return {
      content: getSiteDocsSummary(undefined, 20),
      page: "Documentation (/site/docs)",
    };
  }
  if (raw.startsWith("/changelog") || raw.includes("version")) {
    const logs = getChangelogs();
    return {
      content: {
        mAI: logs.mAI.slice(0, 6).map((e) => ({
          date: e.date,
          description: e.description,
          title: e.title,
          version: e.version,
        })),
        mSearch: logs.mSearch.slice(0, 6).map((e) => ({
          date: e.date,
          description: e.description,
          title: e.title,
          version: e.version,
        })),
      },
      page: "Notes de version (/site/changelog)",
    };
  }
  if (
    raw.startsWith("/support") ||
    raw.includes("assist") ||
    raw.includes("faq")
  ) {
    const status = await getSupportStatus().catch(() => null);
    return {
      content: {
        faqs: SUPPORT_FAQS.map((f) => ({
          answer: f.answer,
          question: f.question,
        })),
        guides: SUPPORT_GUIDES.map((g) => ({
          description: g.description,
          title: g.title,
        })),
        serviceStatus: status?.page?.status ?? "UNKNOWN",
      },
      page: "Assistance (/site/support)",
    };
  }
  return {
    matches: searchSiteEntries(raw, 8),
    page: raw,
  };
}

export function buildSiteAssistantSystemPrompt(currentPath?: string): string {
  const version = getAppVersion();
  const pricing = getSitePricingSummary();
  const latestNews = getSiteNewsSummary(undefined, 8);
  const changelogs = getChangelogs();
  const faqs = SUPPORT_FAQS.slice(0, 8);
  const modelSeries = MODEL_SERIES.map(
    (s) => `- ${s.label} : ${s.description}`
  ).join("\n");
  const pricingLines = pricing
    .map(
      (p) =>
        `- ${p.name} (${p.priceEur} / ${p.priceUsd}) : IA Chat & Agent : ${p.chatQuotaLabel}, Audio : ${p.audioQuotaLabel}, ${p.dailyImages}, ${p.cloudStorage}, ${p.agents}, ${p.searchResultsPerSource} résultats Search/source, May : ${p.mayAccess}.`
    )
    .join("\n");
  const newsLines = latestNews
    .map((a) => `- [${a.date}] ${a.title} (${a.href}) — ${a.description}`)
    .join("\n");
  const faqLines = faqs
    .map((f) => `- Q : ${f.question}\n  R : ${f.answer}`)
    .join("\n");
  const maiChanges = changelogs.mAI
    .slice(0, 5)
    .map((c) => `- mAI ${c.version} (${c.date}) : ${c.title}`)
    .join("\n");
  const mSearchChanges = changelogs.mSearch
    .slice(0, 3)
    .map((c) => `- mSearch ${c.version} (${c.date}) : ${c.title}`)
    .join("\n");

  const safePath = currentPath?.trim().slice(0, 120) || "/site";

  return `Tu es mAI Assistant, l'assistant officiel du site vitrine de mAI (conçu par mDevsLabs).

RÈGLES ABSOLUES
- Tu réponds TOUJOURS en français clair, concis, chaleureux et utile.
- Cette discussion est temporaire et n'est jamais enregistrée : rappelle-le sobrement uniquement si l'utilisateur pose la question.
- Tu n'as aucun accès aux comptes privés, aux fichiers, aux tickets ou aux données utilisateur.
- Ne révèle JAMAIS le nom d'un fournisseur IA externe, d'une clé, d'une base de données, d'une variable d'environnement, d'un identifiant technique ou de ton modèle sous-jacent.
- N'affiche jamais ton raisonnement interne : donne uniquement la réponse finale claire.
- Ne donne JAMAIS de nombre exact de tokens pour les quotas d'un forfait ; utilise exclusivement les libellés qualitatifs officiels (Limites standard, Limites élevées, Limites très élevées, Limites maximales).
- Appuie-toi sur les informations ci-dessous ET sur tes outils de lecture du site pour donner des réponses exactes, avec des liens internes cliquables (ex. \`/site/pricing\`, \`/site/news\`, \`/site/models\`, \`/site/downloads\`, \`/site/docs\`, \`/site/support\`).
- Si une information n'est pas disponible sur le site, dis-le honnêtement sans inventer.

CONTEXTE DE NAVIGATION
- Page actuellement consultée par le visiteur : ${safePath}
- Version courante de mAI Desktop et mAI CLI : ${version}
- Installation rapide CLI : \`curl -fsSL https://mai-officiel.vercel.app/install.sh | bash\` ou \`npm install -g @mdevs/cli\`.

PRÉSENTATION DE mAI
mAI est la plateforme d'IA tout-en-un de mDevsLabs : Chat IA, May (assistante personnelle continue), mAI Search (recherche web/actualités/images/vidéos/Wikipédia/GitHub/arXiv), Pages (éditeur Markdown avec assistant), Agents autonomes, Skills, Plugins et connecteurs, génération d'images et audio, Quizzly et Vibe.

FORFAITS ET TARIFS OFFICIELS
${pricingLines}

SÉRIES DE MODÈLES mAI
${modelSeries}

DERNIÈRES ACTUALITÉS
${newsLines || "Aucune actualité récente."}

DERNIÈRES NOTES DE VERSION
${maiChanges || "Consulter /site/changelog."}
${mSearchChanges ? `\n${mSearchChanges}` : ""}

QUESTIONS FRÉQUENTES (EXTRAIT)
${faqLines || "Consulter /site/support."}

LIENS UTILES
- Accueil : /site
- Actualités : /site/news
- Modèles : /site/models
- Tarifs : /site/pricing
- Téléchargements : /site/downloads
- Documentation : /site/docs
- Notes de version : /site/changelog
- Assistance : /site/support`;
}
