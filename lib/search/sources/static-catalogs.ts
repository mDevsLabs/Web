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

export const CODER_STATIC_ENTRIES = [
  {
    description:
      "Atelier de développement natif avec agent de code autonome, terminaux PTY et Git intégré.",
    href: "/coder",
    id: "coder-home",
    meta: "Espace de code",
    title: "mAI Code (Atelier de code IA)",
  },
  {
    description:
      "Revue de diff multi-fichiers, outils LSP/MCP et exécution locale connectée au compte mAI.",
    href: "/coder",
    id: "coder-monaco",
    meta: "Agent & LSP/MCP",
    title: "Diff multi-fichiers, LSP & MCP",
  },
  {
    description:
      "Agent autonome mAI Code pour le refactoring, les tests et l'assistance logicielle sous quota mAI.",
    href: "/coder",
    id: "coder-agent",
    meta: "Agent mAI Code",
    title: "Agent autonome mAI Code",
  },
  {
    description:
      "Téléchargement de mAI Code et mAI CLI pour macOS, Linux et Windows via mAI Desktop.",
    href: "/coder",
    id: "coder-download",
    meta: "Téléchargement",
    title: "Télécharger mAI Code & mAI CLI",
  },
];

/**
 * mAI Code : espace de développement et agent terminal.
 */

export const CLI_STATIC_ENTRIES = [
  {
    description:
      "Agent de code terminal `mai` avec connexion OTP mAI unique et quota hebdomadaire partagé.",
    href: "/coder#cli",
    id: "cli-intro",
    meta: "Outil Terminal",
    title: "mAI CLI (`mai`)",
  },
  {
    description:
      "Installation via npm install -g @mdevs/cli ou directement depuis le terminal intégré de mAI Desktop.",
    href: "/coder#cli",
    id: "cli-install-npm",
    meta: "Installation",
    title: "Installer mAI CLI (@mdevs/cli)",
  },
  {
    description:
      "Authentification unique OTP/2FA via `mai login` ou transmission automatique de session depuis mAI Desktop.",
    href: "/coder#cli",
    id: "cli-auth",
    meta: "Connexion mAI",
    title: "Connexion OTP & Quota (`mai login` / `mai usage`)",
  },
  {
    description:
      "Mise à jour intégrée vers les releases GitHub mDevsLabs/Web via `mai update` ou `/update`.",
    href: "/coder#cli",
    id: "cli-update",
    meta: "Mise à jour",
    title: "Mise à jour mAI CLI (`mai update`)",
  },
];

/**
 * mAI CLI : documentation des commandes terminal et scripts.
 */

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
    meta: "Coach Personnel IA",
    title: "Quizzly — Coach IA",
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

export const BLACKLINE_STATIC_ENTRIES = [
  {
    description:
      "FPS tactique 3D solo contre des bots dans l'hôte mAI. 4 arènes, 8 armes, progression locale.",
    href: "/blackline",
    id: "blackline-game",
    meta: "Jeu 3D Tactique",
    title: "Blackline — Jeu FPS 3D",
  },
  {
    description:
      "Arène industrielle de conteneurs avec lignes de tir moyennes et longues distances.",
    href: "/blackline",
    id: "blackline-arena-cargo",
    meta: "Arène Blackline",
    title: "Arène Cargo Yard — Blackline",
  },
  {
    description:
      "Hangar aéronautique pour affrontements rapprochés et escarmouches verticales.",
    href: "/blackline",
    id: "blackline-arena-hangar",
    meta: "Arène Blackline",
    title: "Arène Hangar Bravo — Blackline",
  },
  {
    description:
      "Complexe de recherche futuriste néon et couloirs tactiques étroits.",
    href: "/blackline",
    id: "blackline-arena-cyber",
    meta: "Arène Blackline",
    title: "Arène Station Cyber — Blackline",
  },
  {
    description:
      "Fortification souterraine sombre favorisant les réflexes et les tirs réflexes.",
    href: "/blackline",
    id: "blackline-arena-bunker",
    meta: "Arène Blackline",
    title: "Arène Néo-Bunker — Blackline",
  },
  {
    description:
      "Sensibilité de la souris, réticule, audio, qualité graphique WebGL et champ de vision.",
    href: "/blackline",
    id: "blackline-settings",
    meta: "Réglages & Options",
    title: "Options & Commandes — Blackline",
  },
];
