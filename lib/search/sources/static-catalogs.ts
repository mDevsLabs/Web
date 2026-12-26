// Catalogues statiques utilisés par les sources amont de l'index de recherche.
export type UpstreamModel = {
  description?: string;
  id: string;
  name?: string;
  owned_by?: string;
  provider?: string;
};

export const STATIC_IMAGE_MODELS: UpstreamModel[] = [
  {
    description: "Modèle ultra-rapide par Black Forest Labs",
    id: "black-forest-labs/flux-1-schnell",
    name: "FLUX.1 Schnell",
    provider: "Black Forest Labs",
  },
  {
    description: "Modèle phare de synthèse photoréaliste par Black Forest Labs",
    id: "black-forest-labs/flux-1-dev",
    name: "FLUX.1 Dev",
    provider: "Black Forest Labs",
  },
  {
    description: "Modèle de génération d'images et design par Recraft",
    id: "recraft-v3",
    name: "Recraft V3",
    provider: "Recraft",
  },
  {
    description: "Modèle DALL-E 3 par OpenAI",
    id: "dall-e-3",
    name: "DALL-E 3",
    provider: "OpenAI",
  },
];

export const STATIC_AUDIO_MODELS: UpstreamModel[] = [
  {
    description: "Modèle de synthèse vocale (TTS) par Deepgram",
    id: "deepgram/flux-tts:free",
    name: "Deepgram Flux TTS",
    provider: "Deepgram",
  },
  {
    description: "Modèle de synthèse vocale OpenAI",
    id: "openai/tts-1",
    name: "OpenAI TTS-1",
    provider: "OpenAI",
  },
  {
    description: "Modèle de synthèse vocale haute définition OpenAI",
    id: "openai/tts-1-hd",
    name: "OpenAI TTS-1 HD",
    provider: "OpenAI",
  },
];

/**
 * Entrées historiques retirées (mAI Code et mAI CLI ne figurent plus dans la
 * navigation ni dans la recherche globale mAI Web 1.0.0).
 */
export const CODER_STATIC_ENTRIES: Array<{
  description: string;
  href: string;
  id: string;
  meta: string;
  title: string;
}> = [];

export const CLI_STATIC_ENTRIES: Array<{
  description: string;
  href: string;
  id: string;
  meta: string;
  title: string;
}> = [];

export const SETTINGS_STATIC_ENTRIES: Array<{
  description: string;
  href: string;
  id: string;
  keywords: string;
  meta: string;
  title: string;
}> = [
  {
    description:
      "Thème clair/sombre, modèle par défaut, niveau de réflexion et menu favori.",
    href: "/settings?tab=preferences",
    id: "settings-preferences",
    keywords: "theme sombre clair dark mode modele reflexion apparence",
    meta: "Paramètres",
    title: "Préférences & Apparence",
  },
  {
    description:
      "Gérer vos préférences de confidentialité, sécurité 2FA, sessions et mot de passe.",
    href: "/settings?tab=security",
    id: "settings-security",
    keywords: "securite 2fa totp session mot de passe compte",
    meta: "Paramètres",
    title: "Sécurité & Sessions",
  },
  {
    description:
      "Consulter, modifier ou effacer les souvenirs persistés par mAI.",
    href: "/settings?tab=memory",
    id: "settings-memory",
    keywords: "memoire souvenirs contexte personnalisation",
    meta: "Paramètres",
    title: "Mémoire IA",
  },
  {
    description:
      "Régler les notifications mAI, alertes d'actualités et notifications Vibe.",
    href: "/settings?tab=notifications",
    id: "settings-notifications",
    keywords: "notifications alertes cloche actualites vibe",
    meta: "Paramètres",
    title: "Notifications",
  },
  {
    description:
      "Connecter et superviser vos machines locales mAI CLI / exécution distante.",
    href: "/settings?tab=devices",
    id: "settings-devices",
    keywords: "appareils devices cli machine distante code",
    meta: "Paramètres",
    title: "Appareils connectés",
  },
  {
    description:
      "Consulter votre consommation hebdomadaire de jetons, quotas et statistiques.",
    href: "/settings/statistiques",
    id: "settings-stats",
    keywords: "statistiques usage quotas tokens forfait consommation",
    meta: "Paramètres",
    title: "Statistiques & Quotas",
  },
  {
    description:
      "Configurer les règles, l'autonomie et les modèles du mode Agent.",
    href: "/settings/agent",
    id: "settings-agent",
    keywords: "agent autonome reflexion outils permissions",
    meta: "Paramètres",
    title: "Paramètres du mode Agent",
  },
  {
    description:
      "Écouter les pistes mAI Music, créer des playlists et lancer des mix radio.",
    href: "/music",
    id: "app-music",
    keywords: "music musique pistes playlists mix radio ecouter",
    meta: "Application",
    title: "mAI Music",
  },
  {
    description:
      "Explorer les plugins, connecteurs, serveurs MCP, skills et apps communautaires.",
    href: "/tools",
    id: "app-tools",
    keywords: "outils tools plugins mcp skills extensions",
    meta: "Application",
    title: "Catalogue d'Outils",
  },
  {
    description:
      "Planifier des tâches récurrentes, rappels et automatisations mAI.",
    href: "/planning",
    id: "app-planning",
    keywords: "planning planification taches rappels cron",
    meta: "Application",
    title: "Planification & Tâches",
  },
];

export const QUIZZLY_STATIC_ENTRIES = [
  {
    description:
      "Révisez le collège et le lycée, un quiz à la fois. Parcours personnalisé par niveau.",
    href: "/quizzly",
    id: "quizzly-parcours",
    meta: "Parcours Quizzly",
    title: "Quizzly — Parcours et Révisions",
  },
  {
    description:
      "Fiches de synthèse, résumés de leçons et repères essentiels par matière.",
    href: "/quizzly/synthese",
    id: "quizzly-synthese",
    meta: "Fiches & Synthèse",
    title: "Quizzly — Fiches de Révision et Synthèses",
  },
  {
    description:
      "Votre tuteur personnel d'intelligence artificielle : posez vos questions et analysez vos erreurs.",
    href: "/quizzly/coach",
    id: "quizzly-coach",
    meta: "Assistant IA",
    title: "Quizzly — May",
  },
  {
    description:
      "Importez vos cours PDF, DOCX ou notes et générez automatiquement des quiz et fiches de synthèse.",
    href: "/quizzly/cours",
    id: "quizzly-cours",
    meta: "Import de cours",
    title: "Quizzly — Mes cours",
  },
  {
    description:
      "Flashcards à répétition espacée (SRS) générées depuis vos fiches de synthèse et cours importés.",
    href: "/quizzly/revisions",
    id: "quizzly-revisions",
    meta: "Révisions SRS",
    title: "Quizzly — Révisions SRS",
  },
  {
    description:
      "Simulez un Brevet blanc, Bac blanc ou quiz de rattrapage ciblé sur vos erreurs.",
    href: "/quizzly/examens",
    id: "quizzly-examens",
    meta: "Examens & Rattrapage",
    title: "Quizzly — Examens blancs",
  },
  {
    description:
      "Ligues hebdomadaires (Bronze à Champion) et classement compétitif des élèves.",
    href: "/quizzly/ligues",
    id: "quizzly-ligues",
    meta: "Ligues & Classement",
    title: "Quizzly — Ligues",
  },
  {
    description:
      "Ajoutez vos amis, envoyez des cadeaux, relevez des défis 1v1 et rejoignez des ligues privées.",
    href: "/quizzly/amis",
    id: "quizzly-amis",
    meta: "Social & Défis",
    title: "Quizzly — Amis & Défis",
  },
  {
    description:
      "Groupes-classes, devoirs assignés et suivi de progression pour enseignants et élèves.",
    href: "/quizzly/classe",
    id: "quizzly-classe",
    meta: "Espace Classe",
    title: "Quizzly — Classe & Devoirs",
  },
  {
    description:
      "Quêtes quotidiennes et hebdomadaires pour accumuler des points d'XP et des gemmes.",
    href: "/quizzly/quetes",
    id: "quizzly-quetes",
    meta: "Défis & Quêtes",
    title: "Quizzly — Quêtes",
  },
  {
    description:
      "Boutique d'XP, gel de streak, boosters x2 d'apprentissage et cadres de personnalisation.",
    href: "/quizzly/boutique",
    id: "quizzly-boutique",
    meta: "Boutique d'XP",
    title: "Quizzly — Boutique",
  },
  {
    description:
      "Statistiques d'apprentissage, suivi de série de révision (streak) et profil public.",
    href: "/quizzly/profil",
    id: "quizzly-profil",
    meta: "Profil & Statistiques",
    title: "Quizzly — Profil",
  },
  {
    description:
      "Quiz, cours et exercices de mathématiques : calcul, algèbre, géométrie, probabilités et fonctions.",
    href: "/quizzly",
    id: "quizzly-maths",
    meta: "Matière · Mathématiques",
    title: "Mathématiques — Quizzly",
  },
  {
    description:
      "Grammaire, conjugaison, vocabulaire, analyse de texte et littérature française.",
    href: "/quizzly",
    id: "quizzly-francais",
    meta: "Matière · Français",
    title: "Français — Quizzly",
  },
  {
    description:
      "Grandes périodes historiques, géographie des territoires et enseignement moral et civique (EMC).",
    href: "/quizzly",
    id: "quizzly-histoire",
    meta: "Matière · Histoire-Géo",
    title: "Histoire-Géographie & EMC — Quizzly",
  },
  {
    description:
      "Matière, mouvements, énergie, électricité, réactions chimiques et lois de la physique.",
    href: "/quizzly",
    id: "quizzly-physique",
    meta: "Matière · Physique-Chimie",
    title: "Physique-Chimie — Quizzly",
  },
  {
    description:
      "Le vivant, la Terre, le système solaire, la génétique et le corps humain.",
    href: "/quizzly",
    id: "quizzly-svt",
    meta: "Matière · SVT",
    title: "Sciences de la Vie et de la Terre (SVT) — Quizzly",
  },
  {
    description:
      "Vocabulaire anglais, verbes irréguliers, compréhension écrite et structures grammaticales.",
    href: "/quizzly",
    id: "quizzly-anglais",
    meta: "Matière · Anglais",
    title: "Anglais — Quizzly",
  },
  {
    description:
      "Conjugaison, vocabulaire espagnol, culture et expression hispanophone.",
    href: "/quizzly",
    id: "quizzly-espagnol",
    meta: "Matière · Espagnol",
    title: "Espagnol — Quizzly",
  },
  {
    description:
      "Notions du baccalauréat : la liberté, la justice, la raison, l'art, le devoir et la vérité.",
    href: "/quizzly",
    id: "quizzly-philosophie",
    meta: "Matière · Philosophie",
    title: "Philosophie — Quizzly",
  },
  {
    description:
      "Économie, sociologie, organisation des marchés, politiques économiques et stratification sociale.",
    href: "/quizzly",
    id: "quizzly-ses",
    meta: "Matière · SES",
    title: "Sciences Économiques et Sociales (SES) — Quizzly",
  },
];
