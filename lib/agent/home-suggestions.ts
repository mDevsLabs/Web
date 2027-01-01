/**
 * Catalogues de suggestions d'accueil pour les modes Agent et Plan.
 *
 * Ces pistes sont conçues spécifiquement pour le travail multi-étapes (Agent)
 * et l'analyse/planification en lecture seule (Plan). Cliquer sur une carte
 * préremplit la zone de saisie afin que l'utilisateur ajuste le contexte avant
 * de lancer l'exécution.
 */

export type AgentSuggestionCategory =
  "analyse" | "automatisation" | "code" | "recherche";

export type PlanSuggestionCategory =
  "architecture" | "audit" | "migration" | "roadmap";

export type HomeSuggestionItem<TCategory extends string> = {
  category: TCategory;
  id: string;
  prompt: string;
  title: string;
};

export const AGENT_SUGGESTION_CATEGORIES: readonly {
  id: "all" | AgentSuggestionCategory;
  label: string;
}[] = [
  { id: "all", label: "Tout" },
  { id: "recherche", label: "Rechercher" },
  { id: "code", label: "Coder" },
  { id: "analyse", label: "Analyser" },
  { id: "automatisation", label: "Automatiser" },
];

export const AGENT_CATEGORY_LABELS: Record<AgentSuggestionCategory, string> = {
  analyse: "Analyse",
  automatisation: "Automatisation",
  code: "Code",
  recherche: "Recherche",
};

export const AGENT_HOME_SUGGESTIONS: readonly HomeSuggestionItem<AgentSuggestionCategory>[] =
  [
    {
      category: "recherche",
      id: "agent-veille-comparative",
      prompt:
        "Effectue une recherche web comparative entre 3 solutions pour répondre à mon besoin, vérifie leurs limites et tarifs, puis rédige une recommandation structurée dans une note claire.",
      title: "Comparatif web approfondi",
    },
    {
      category: "code",
      id: "agent-audit-refactor",
      prompt:
        "Analyse ce module TypeScript, identifie les bugs potentiels ou duplications, puis propose un correctif minimal et testable sans casser les contrats existants.",
      title: "Audit & refactor ciblé",
    },
    {
      category: "analyse",
      id: "agent-synthese-fichiers",
      prompt:
        "Lis les fichiers joints (PDF, CSV ou notes), extrais les chiffres clés, signale les incohérences éventuelles et produis une synthèse exécutive en 5 points.",
      title: "Synthèse de documents",
    },
    {
      category: "automatisation",
      id: "agent-rapport-periodique",
      prompt:
        "Prépare un modèle de rapport hebdomadaire automatisé comprenant : avancées clés, indicateurs suivis, risques bloquants et prochaines actions priorisées.",
      title: "Rapport hebdomadaire",
    },
    {
      category: "recherche",
      id: "agent-dossier-marche",
      prompt:
        "Monte un dossier de veille complet sur ce sujet : acteurs majeurs, tendances récentes, opportunités concrètes et sources vérifiables classées par pertinence.",
      title: "Dossier de veille sourcé",
    },
    {
      category: "code",
      id: "agent-tests-unitaires",
      prompt:
        "Rédige une suite de tests unitaires couvrant les cas nominaux, les cas limites et les erreurs d'accès pour cette fonctionnalité, puis liste les points non couverts.",
      title: "Suite de tests ciblée",
    },
    {
      category: "analyse",
      id: "agent-revue-spec",
      prompt:
        "Compare cette spécification produit avec l'implémentation actuelle et dresse la liste précise des écarts, oublis et risques de régression par ordre de priorité.",
      title: "Contrôle spec vs code",
    },
    {
      category: "automatisation",
      id: "agent-checklist-release",
      prompt:
        "Construis un dossier de mise en production prêt à suivre : migrations, variables d'environnement, contrôles de sécurité, plan de rollback et note de version.",
      title: "Dossier de release",
    },
    {
      category: "recherche",
      id: "agent-benchmark-modeles",
      prompt:
        "Compare les dernières options open-source et API adaptées à mon cas d'usage (latence, coût, qualité, confidentialité) et synthétise un tableau de décision.",
      title: "Benchmark technique",
    },
    {
      category: "code",
      id: "agent-debug-incident",
      prompt:
        "Aide-moi à isoler la cause racine de cette erreur : formule 3 hypothèses classées, vérifie chacune sur les journaux ou le code fourni et propose le correctif exact.",
      title: "Diagnostic d'erreur",
    },
    {
      category: "analyse",
      id: "agent-audit-ux",
      prompt:
        "Examine ce parcours utilisateur étape par étape (clarté, accessibilité, mobile, états vides et erreurs) et produis un plan d'améliorations immédiatement actionnables.",
      title: "Revue UX & accessibilité",
    },
    {
      category: "automatisation",
      id: "agent-workflow-mcp",
      prompt:
        "Conçois un workflow multi-étapes combinant recherche, synthèse et écriture dans mes outils connectés, avec points de validation humaine avant toute action externe.",
      title: "Workflow multi-outils",
    },
  ];

export const PLAN_SUGGESTION_CATEGORIES: readonly {
  id: "all" | PlanSuggestionCategory;
  label: string;
}[] = [
  { id: "all", label: "Tout" },
  { id: "architecture", label: "Architecture" },
  { id: "audit", label: "Audit" },
  { id: "migration", label: "Migration" },
  { id: "roadmap", label: "Roadmap" },
];

export const PLAN_CATEGORY_LABELS: Record<PlanSuggestionCategory, string> = {
  architecture: "Architecture",
  audit: "Audit",
  migration: "Migration",
  roadmap: "Roadmap",
};

export const PLAN_HOME_SUGGESTIONS: readonly HomeSuggestionItem<PlanSuggestionCategory>[] =
  [
    {
      category: "architecture",
      id: "plan-adr-systeme",
      prompt:
        "Analyse mon besoin en lecture seule et rédige une proposition d'architecture (ADR) comparant 2 options avec avantages, risques, coûts et critères de choix.",
      title: "Architecture & ADR",
    },
    {
      category: "audit",
      id: "plan-audit-securite",
      prompt:
        "Réalise un plan d'audit sécurité en lecture seule : surfaces exposées, contrôle d'accès, validation d'entrées, secrets et checklist de vérification priorisée.",
      title: "Audit sécurité",
    },
    {
      category: "migration",
      id: "plan-migration-sans-coupure",
      prompt:
        "Prépare un plan de migration progressif sans interruption de service : étapes ordonnées, garde-fous de compatibilité, critères de validation et procédure de retour arrière.",
      title: "Migration sans régression",
    },
    {
      category: "roadmap",
      id: "plan-roadmap-30-60-90",
      prompt:
        "Établis une feuille de route produit sur 30 / 60 / 90 jours à partir de mon objectif, avec jalons mesurables, dépendances critiques et quick wins initiaux.",
      title: "Feuille de route 30/60/90",
    },
    {
      category: "architecture",
      id: "plan-decoupage-module",
      prompt:
        "Étudie cette fonctionnalité et conçois un découpage clair en modules, types et contrats d'API avant de commencer toute écriture de code.",
      title: "Découpage modulaire",
    },
    {
      category: "audit",
      id: "plan-audit-performance",
      prompt:
        "Dresse un diagnostic des goulots d'étranglement potentiels (requêtes, rendu client, cache, bundle) et propose un plan d'optimisation ordonné par impact.",
      title: "Plan de performance",
    },
    {
      category: "migration",
      id: "plan-refonte-db",
      prompt:
        "Conçois un plan de migration de schéma PostgreSQL strictement additif et idempotent, incluant le séquencement applicatif et les vérifications post-déploiement.",
      title: "Migration base de données",
    },
    {
      category: "roadmap",
      id: "plan-decoupage-tickets",
      prompt:
        "Transforme cette idée de projet en une liste de tâches ordonnées avec estimation de complexité, risques techniques et critères d'acceptation précis.",
      title: "Découpage en tâches",
    },
    {
      category: "architecture",
      id: "plan-strategie-cache",
      prompt:
        "Propose une stratégie de mise en cache et d'invalidation adaptée à mes contraintes de fraîcheur, de charge et de budget d'infrastructure.",
      title: "Stratégie de cache",
    },
    {
      category: "audit",
      id: "plan-strategie-tests",
      prompt:
        "Définis une stratégie de tests réaliste (unitaires, intégration, E2E) en ciblant les parcours critiques, les mocks nécessaires et les risques de régression.",
      title: "Stratégie de tests",
    },
    {
      category: "migration",
      id: "plan-modernisation-deps",
      prompt:
        "Analyse l'impact d'une montée de version majeure : changements cassants attendus, fichiers concernés, ordre de migration et contrôles de non-régression.",
      title: "Montée de version",
    },
    {
      category: "roadmap",
      id: "plan-reponse-incident",
      prompt:
        "Rédige un plan d'investigation et de mitigation pour cet incident : actions immédiates, hypothèses à vérifier, communication utilisateur et mesures préventives.",
      title: "Plan de réponse incident",
    },
  ];
