import {
  getTierImageDailyLimit as getTierImageDailyLimitFromPlan,
  getTierSpeechWeeklyLimit,
} from "@/lib/plans/tier-limits";

export const isProductionEnvironment = process.env.NODE_ENV === "production";
export const isDevelopmentEnvironment = process.env.NODE_ENV === "development";
export const isTestEnvironment = Boolean(
  process.env.PLAYWRIGHT_TEST_BASE_URL ||
    process.env.PLAYWRIGHT ||
    process.env.CI_PLAYWRIGHT
);

// Cookie de session. En production, le préfixe `__Host-` est imposé par le
// navigateur : il garantit `Secure`, `Path=/` et l'ABSENCE de `Domain`, donc
// qu'aucun sous-domaine ne peut le poser ou l'écraser. En dev HTTP, le préfixe
// est refusé par les navigateurs : on garde l'ancien nom.
// `MAI_SESSION_COOKIE_LEGACY` reste lu le temps que les sessions émises avant
// le changement expirent (7 jours au plus).
const MAI_SESSION_COOKIE_BASE = "mai_session_token";
export const MAI_SESSION_COOKIE_LEGACY = MAI_SESSION_COOKIE_BASE;
export const MAI_SESSION_COOKIE = isProductionEnvironment
  ? `__Host-${MAI_SESSION_COOKIE_BASE}`
  : MAI_SESSION_COOKIE_BASE;
// Ordre de lecture : nom courant d'abord, ancien nom ensuite.
export const MAI_SESSION_COOKIE_NAMES = [
  MAI_SESSION_COOKIE,
  MAI_SESSION_COOKIE_LEGACY,
] as const;
export const MAI_MAINTENANCE_BYPASS_COOKIE = "mai_maintenance_bypass";
export const MAI_API_URL = process.env.MAI_API_URL || "https://mai.val.run";
// URL absolue conservée pour les réponses API consommées hors du navigateur.
export const MAI_UPGRADE_URL = "https://mai-devs.vercel.app/pricing";
// Navigation dans l'application intégrée au shell Next.js.
export const APP_PRICING_URL = "/site/pricing";

// Handoff Cloud -> chat : pièce jointe en attente (sessionStorage)
export const MAI_PENDING_ATTACHMENT_KEY = "mai-pending-attachment";

// Plafond de caractères d'une entrée de mémoire — aligné sur la contrainte
// CHECK `char_length(content) <= 2000` de la table UserMemory (migration 0010).
// Partagé client/serveur (lib/db/queries est server-only), d'où sa place ici.
export const MEMORY_CONTENT_MAX_LENGTH = 2000;

// ─────────────────────────────────────────────
// App version & legal
// La version est lue dans package.json (lib/version.ts) et réexportée ici pour
// que l'interface consomme une seule entrée. Ne jamais la redéclarer localement.
// ─────────────────────────────────────────────
export { APP_VERSION } from "@/lib/version";
export const APP_NAME = "mAI";
// Année de copyright calculée À LA DEMANDE, jamais au chargement du module.
// Une lecture d'horloge au niveau module (`new Date()`) fait échouer le
// prérendu Next.js 16 (cacheComponents) de TOUTE route qui importe ce fichier
// — dont `/site`, via `lib/auth/session` et le layout `(chat)`. La fonction
// garde la sémantique « année courante » tout en restant hors du shell
// prérendu : un appelant serveur doit la placer dans un scope `"use cache"`
// (ou `<Suspense>` + `connection()`), un appelant client peut l'appeler
// directement.
export function getAppCopyright(): string {
  return `© ${new Date().getFullYear()} mAI — Tous droits réservés`;
}
export const APP_SUPPORT_URL = "/site/support";
export const LEGAL_LINKS = [
  { href: "/site/legal", label: "Mentions légales" },
  { href: "/site/legal/privacy", label: "Confidentialité" },
  { href: "/site/legal/terms", label: "CGU" },
] as const;
export const TERMS_URL = LEGAL_LINKS[2].href;

// Limites quotidiennes de génération d'images par tier.
// Source unique de vérité : lib/plans/tier-limits.ts (miroir du backend Val Town).
export function getTierImageDailyLimit(tier?: string | null): number {
  return getTierImageDailyLimitFromPlan(tier);
}

// Limites hebdomadaires de tokens Speech par tier.
// Source unique de vérité : lib/plans/tier-limits.ts (miroir du backend Val Town).
export function getTierSpeechLimit(tier?: string | null): number {
  return getTierSpeechWeeklyLimit(tier);
}

export type ChatSuggestionCategory =
  | "analyse"
  | "code"
  | "creation"
  | "redaction"
  | "tendances";

export type ChatHomeSuggestion = {
  id: string;
  title: string;
  prompt: string;
  category: ChatSuggestionCategory;
};

export const CHAT_HOME_SUGGESTIONS: readonly ChatHomeSuggestion[] = [
  {
    category: "analyse",
    id: "concept-analogies",
    prompt:
      "Analyse ce concept et explique-le avec des analogies simples et concrètes",
    title: "Vulgariser un concept",
  },
  {
    category: "redaction",
    id: "relance-client",
    prompt:
      "Rédige un e-mail professionnel pour relancer un client de manière courtoise",
    title: "Relance client courtoise",
  },
  {
    category: "creation",
    id: "structurer-projet",
    prompt:
      "Aide-moi à structurer et découper un projet complexe en étapes claires",
    title: "Découper un projet",
  },
  {
    category: "code",
    id: "optimiser-fonction",
    prompt:
      "Optimise cette fonction pour améliorer ses performances et sa lisibilité",
    title: "Optimiser une fonction",
  },
  {
    category: "code",
    id: "architecture-moderne",
    prompt:
      "Explique-moi les principes fondamentaux de l'architecture logicielle moderne",
    title: "Architecture logicielle",
  },
  {
    category: "redaction",
    id: "rapport-strategique",
    prompt:
      "Propose-moi un plan détaillé pour rédiger un rapport stratégique convaincant",
    title: "Plan de rapport stratégique",
  },
  {
    category: "redaction",
    id: "contrat-freelance",
    prompt:
      "Génère un modèle de contrat de prestation de services adapté au freelancing",
    title: "Modèle de contrat",
  },
  {
    category: "code",
    id: "securite-web-prod",
    prompt:
      "Quelles sont les meilleures pratiques pour sécuriser une application web en production ?",
    title: "Sécurité web en production",
  },
  {
    category: "analyse",
    id: "entretien-technique",
    prompt:
      "Aide-moi à préparer un entretien technique avec des questions ciblées",
    title: "Préparer un entretien",
  },
  {
    category: "analyse",
    id: "synthese-sources",
    prompt:
      "Rédige une synthèse claire et concise à partir de plusieurs sources d'information",
    title: "Synthèse multi-sources",
  },
  {
    category: "tendances",
    id: "veille-automatisee",
    prompt:
      "Comment mettre en place une veille technologique efficace et automatisée ?",
    title: "Organiser sa veille tech",
  },
  {
    category: "creation",
    id: "strategie-contenu",
    prompt:
      "Propose une stratégie de contenu hebdomadaire pour accroître ma visibilité",
    title: "Stratégie éditoriale",
  },
  {
    category: "code",
    id: "schema-ecommerce",
    prompt:
      "Conçois une structure de base de données relationnelle pour une plateforme e-commerce",
    title: "Schéma SQL e-commerce",
  },
  {
    category: "redaction",
    id: "intro-commerciale",
    prompt:
      "Rédige une introduction percutante pour une présentation commerciale",
    title: "Accroche commerciale",
  },
  {
    category: "analyse",
    id: "ml-supervise",
    prompt:
      "Explique la différence entre l'apprentissage supervisé et non supervisé",
    title: "ML supervisé vs non supervisé",
  },
  {
    category: "analyse",
    id: "goulots-workflow",
    prompt:
      "Aide-moi à identifier les goulots d'étranglement dans un workflow d'équipe",
    title: "Audit de workflow",
  },
  {
    category: "creation",
    id: "gestion-priorites",
    prompt:
      "Propose-moi un plan d'action pour améliorer la gestion de mes priorités au quotidien",
    title: "Prioriser sa semaine",
  },
  {
    category: "code",
    id: "script-tri",
    prompt:
      "Écris un script d'automatisation pour le traitement et le tri de fichiers",
    title: "Script d'automatisation",
  },
  {
    category: "code",
    id: "api-rest-robuste",
    prompt:
      "Quelles sont les méthodes éprouvées pour concevoir une API REST robuste ?",
    title: "Concevoir une API REST",
  },
  {
    category: "redaction",
    id: "note-cadrage",
    prompt:
      "Rédige une note de cadrage pour le lancement d'une nouvelle fonctionnalité logicielle",
    title: "Note de cadrage produit",
  },
  {
    category: "creation",
    id: "pitch-deux-minutes",
    prompt:
      "Comment élaborer un pitch de projet percutant en moins de deux minutes ?",
    title: "Pitch en 2 minutes",
  },
  {
    category: "code",
    id: "typescript-generiques",
    prompt:
      "Explique les concepts clés de TypeScript comme les types génériques et conditionnels",
    title: "TypeScript avancé",
  },
  {
    category: "analyse",
    id: "synthese-volumineuse",
    prompt:
      "Aide-moi à synthétiser un document volumineux en points clés actionnables",
    title: "Résumer un long document",
  },
  {
    category: "code",
    id: "perf-web",
    prompt:
      "Quelles stratégies adopter pour réduire le temps de chargement d'un site web ?",
    title: "Performance Web & LCP",
  },
];

export const suggestions = CHAT_HOME_SUGGESTIONS.map((item) => item.prompt);
