import type {
  AgentToolAvailability,
  AgentToolPermissions,
  ToolCategory,
} from "@/lib/agent/types";

// Catalogue des outils Agent : source unique des métadonnées (libellé, famille,
// permission par défaut) partagée entre l'exécution serveur et l'interface.
// Module neutre, importable côté client : le sélecteur d'outils et la timeline
// n'importent donc jamais une fonction serveur juste pour afficher un libellé.

export type AgentToolMetadata = {
  availability: AgentToolAvailability;
  category: ToolCategory;
  description: string;
  id: string;
  name: string;
  permissions: AgentToolPermissions;
};

export const AGENT_TOOL_CATALOG: Record<string, AgentToolMetadata> = {
  ask_user: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Pose de 1 à 6 questions précises à l'utilisateur (choix unique, choix multiples, texte, curseur numérique, oui/non, date) lorsqu'une information manque et qu'aucune hypothèse raisonnable n'est possible. Chaque question porte un identifiant unique, un type de réponse, des choix éventuels (obligatoires pour les types à choix), une valeur par défaut facultative et son caractère obligatoire. Le run se suspend jusqu'à la réponse de l'utilisateur, puis reprend au même endroit.",
    id: "ask_user",
    name: "Question à l'utilisateur",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  attach_to_project: {
    availability: {
      categories: ["project"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "project",
    description:
      "Enregistre un livrable déjà créé dans un projet de l'utilisateur, pour que le résultat reste consultable avec le reste du projet. Exige un accord explicite : la demande précise le livrable et le projet.",
    id: "attach_to_project",
    name: "Ajouter un résultat au projet",
    permissions: {
      default: "ask",
      impact: "external_mutation",
      readOnly: false,
    },
  },
  calculator: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Effectue un calcul mathématique exact (+, -, *, /, %, ^, parenthèses) sans approximation ni exécution de code arbitraire.",
    id: "calculator",
    name: "Calculatrice exacte",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  code_execution: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Exécute du code Python ou JavaScript côté navigateur (Pyodide) pour calculer, traiter des données ou vérifier un algorithme. Jamais exécuté sur le serveur et exclu du mode Plan.",
    id: "code_execution",
    name: "Exécution de code (navigateur)",
    permissions: {
      default: "auto",
      impact: "local_creation",
      readOnly: false,
    },
  },
  computerbrowserclick: {
    availability: {
      categories: ["internal", "web"],
      requires: { tools: true },
      tiers: ["plus", "pro", "max"],
    },
    category: "web",
    description:
      "Clique sur un élément d'une page web publique dans la machine virtuelle cloud (navigation publique uniquement, aucun compte ni CAPTCHA).",
    id: "computerbrowserclick",
    name: "Cliquer sur une page (VM)",
    permissions: {
      default: "auto",
      impact: "external_mutation",
      readOnly: false,
    },
  },
  computerbrowserdownload: {
    availability: {
      categories: ["internal", "web", "files"],
      requires: { tools: true },
      tiers: ["plus", "pro", "max"],
    },
    category: "files",
    description:
      "Télécharge un petit fichier depuis une URL publique vers l'espace partagé de la machine virtuelle (1 Go, 7 jours ; exécutables refusés).",
    id: "computerbrowserdownload",
    name: "Télécharger un fichier (VM)",
    permissions: {
      default: "auto",
      impact: "local_creation",
      readOnly: false,
    },
  },
  computerbrowseropen: {
    availability: {
      categories: ["internal", "web"],
      requires: { tools: true },
      tiers: ["plus", "pro", "max"],
    },
    category: "web",
    description:
      "Ouvre une URL web publique dans le navigateur isolé de la machine virtuelle cloud (lecture seule, profil vierge).",
    id: "computerbrowseropen",
    name: "Ouvrir une page web (VM)",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  computerbrowsersubmit: {
    availability: {
      categories: ["internal", "web"],
      requires: { tools: true },
      tiers: ["plus", "pro", "max"],
    },
    category: "web",
    description:
      "Envoie un formulaire public depuis la machine virtuelle (hors connexion/paiement). Approbation explicite requise.",
    id: "computerbrowsersubmit",
    name: "Envoyer un formulaire (VM)",
    permissions: {
      default: "ask",
      impact: "external_mutation",
      readOnly: false,
    },
  },
  computerbrowsertype: {
    availability: {
      categories: ["internal", "web"],
      requires: { tools: true },
      tiers: ["plus", "pro", "max"],
    },
    category: "web",
    description:
      "Saisit du texte dans un champ d'une page publique dans la machine virtuelle (jamais de mot de passe ni donnée bancaire).",
    id: "computerbrowsertype",
    name: "Saisir sur une page (VM)",
    permissions: {
      default: "auto",
      impact: "external_mutation",
      readOnly: false,
    },
  },
  computereraseworkspace: {
    availability: {
      categories: ["internal", "files"],
      requires: { tools: true },
      tiers: ["plus", "pro", "max"],
    },
    category: "files",
    description:
      "Efface intégralement l'espace de travail partagé de la machine virtuelle cloud. Approbation explicite obligatoire.",
    id: "computereraseworkspace",
    name: "Effacer l'espace VM",
    permissions: {
      default: "ask",
      destructive: true,
      impact: "deletion",
      readOnly: false,
    },
  },
  computerfiledelete: {
    availability: {
      categories: ["internal", "files"],
      requires: { tools: true },
      tiers: ["plus", "pro", "max"],
    },
    category: "files",
    description:
      "Supprime un fichier temporaire de l'espace de travail de la machine virtuelle (jamais de la bibliothèque mAI). Approbation requise.",
    id: "computerfiledelete",
    name: "Supprimer un fichier (VM)",
    permissions: {
      default: "ask",
      destructive: true,
      impact: "deletion",
      readOnly: false,
    },
  },
  computerfilelist: {
    availability: {
      categories: ["internal", "files"],
      requires: { tools: true },
      tiers: ["plus", "pro", "max"],
    },
    category: "files",
    description:
      "Liste les fichiers présents dans l'espace de travail temporaire partagé (1 Go, 7 jours) de la machine virtuelle cloud.",
    id: "computerfilelist",
    name: "Lister les fichiers (VM)",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  computerfileread: {
    availability: {
      categories: ["internal", "files"],
      requires: { tools: true },
      tiers: ["plus", "pro", "max"],
    },
    category: "files",
    description:
      "Lit le contenu textuel borné d'un fichier de l'espace de travail de la machine virtuelle cloud (lecture seule).",
    id: "computerfileread",
    name: "Lire un fichier (VM)",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  computerfilesendtothread: {
    availability: {
      categories: ["internal", "files", "library"],
      requires: { tools: true },
      tiers: ["plus", "pro", "max"],
    },
    category: "files",
    description:
      "Analyse un fichier de la machine virtuelle, l'enregistre dans la Bibliothèque mAI de l'utilisateur et renvoie son lien.",
    id: "computerfilesendtothread",
    name: "Importer un fichier depuis la VM",
    permissions: {
      default: "auto",
      impact: "local_creation",
      readOnly: false,
    },
  },
  computerfilewrite: {
    availability: {
      categories: ["internal", "files"],
      requires: { tools: true },
      tiers: ["plus", "pro", "max"],
    },
    category: "files",
    description:
      "Écrit un fichier non exécutable dans l'espace de travail partagé de la machine virtuelle (1 Go, 7 jours).",
    id: "computerfilewrite",
    name: "Écrire un fichier (VM)",
    permissions: {
      default: "auto",
      impact: "local_creation",
      readOnly: false,
    },
  },
  computerterminalexec: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: ["plus", "pro", "max"],
    },
    category: "internal",
    description:
      "Exécute une commande dans le terminal Linux isolé de la machine virtuelle cloud (Python, Node.js, outils POSIX ; 5 min max ; zéro sudo/installation).",
    id: "computerterminalexec",
    name: "Exécuter dans le terminal (VM)",
    permissions: {
      default: "auto",
      impact: "local_creation",
      readOnly: false,
    },
  },
  convert_units: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Convertit des valeurs entre unités courantes (longueur, masse, température, données numériques, durée).",
    id: "convert_units",
    name: "Convertisseur d'unités",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  create_artifact: {
    availability: {
      categories: ["artifact"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "artifact",
    description:
      "Crée un livrable consultable à côté de la conversation : document texte, code, feuille de calcul ou page HTML. À utiliser pour tout contenu long ou structuré plutôt que de le déverser dans le message.",
    id: "create_artifact",
    name: "Créer un livrable",
    permissions: { default: "auto", impact: "local_creation" },
  },
  date_time: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Donne la date, l'heure exacte, la semaine ISO et convertit une date vers un autre fuseau horaire IANA.",
    id: "date_time",
    name: "Date et heure",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  export_deliverable: {
    availability: {
      categories: ["artifact"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "artifact",
    description:
      "Crée un livrable tabulaire consultable et téléchargeable (CSV, tableau Markdown ou page HTML) à partir de données structurées. À utiliser pour un export, un tableau de synthèse ou un comparatif plutôt que de déverser les lignes dans la réponse.",
    id: "export_deliverable",
    name: "Exporter un livrable",
    permissions: { default: "auto", impact: "local_creation", readOnly: false },
  },
  fetch_rss: {
    availability: {
      categories: ["web"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "web",
    description:
      "Lit les derniers articles d'un flux RSS ou Atom public (protégé SSRF) pour une veille ou une synthèse.",
    id: "fetch_rss",
    name: "Lire un flux RSS",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  generate_audio: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Synthétise un audio (voix) via mAI Audio Studio à partir d'un texte. Utilise cet outil dès que l'utilisateur demande de parler, synthétiser, vocaliser ou créer un son. Renvoie audio_url, à jouer directement dans la réponse.",
    id: "generate_audio",
    name: "Créer un audio",
    permissions: { default: "auto", impact: "local_creation", readOnly: false },
  },
  generate_image: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Génère une image via mAI Studio à partir d'une description détaillée. Utilise cet outil dès que l'utilisateur demande de créer, générer, dessiner ou illustrer une image. L'URL de l'image produite est renvoyée et doit être présentée dans la réponse.",
    id: "generate_image",
    name: "Créer une image",
    permissions: { default: "auto", impact: "local_creation", readOnly: false },
  },
  manage_memory: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Gère la mémoire personnalisée de l'utilisateur : ajouter (add), supprimer (delete), lister (list) ou rechercher (search) des informations durables le concernant (préférences, faits, contexte). Utilise cet outil quand l'utilisateur demande de retenir, d'oublier ou de retrouver des informations mémorisées.",
    id: "manage_memory",
    name: "Gérer la mémoire",
    permissions: {
      default: "ask",
      impact: "external_mutation",
      readOnly: false,
    },
  },
  read_file: {
    availability: {
      categories: ["files", "library"],
      requires: { files: true, tools: true },
      tiers: "all",
    },
    category: "files",
    description:
      "Lit un document (PDF, DOCX, CSV, texte, JSON) depuis la bibliothèque de l'utilisateur ou depuis une URL publique, et renvoie son texte par pages ou sections. À utiliser avant d'analyser un fichier, jamais en devinant son contenu.",
    id: "read_file",
    name: "Lire un fichier",
    permissions: { default: "auto", readOnly: true },
  },
  read_url: {
    availability: {
      categories: ["web"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "web",
    description:
      "Lit et extrait le texte propre d'une page Web ou d'une documentation technique à partir de son URL http(s), en retirant scripts, styles et menus. À utiliser pour analyser une source précise repérée par recherche, jamais en devinant son contenu.",
    id: "read_url",
    name: "Lire une page web",
    permissions: { default: "auto", readOnly: true },
  },
  search_web: {
    availability: {
      categories: ["web"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "web",
    description:
      "Recherche des informations à jour sur le Web et renvoie des résultats structurés (titre, extrait, URL, source). Les sources peuvent être citées directement dans la réponse finale.",
    id: "search_web",
    name: "Recherche Web",
    permissions: { default: "auto", readOnly: true },
  },
  search_workspace: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Recherche en lecture seule dans l'espace mAI de l'utilisateur (conversations, documents/pages, projets).",
    id: "search_workspace",
    name: "Rechercher dans l'espace mAI",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  suggest_followups: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Propose 2 à 4 réponses de suivi ou questions cliquables qui s'envoient automatiquement lorsque l'utilisateur clique dessus.",
    id: "suggest_followups",
    name: "Suggestions de suivi",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  tasks: {
    availability: {
      categories: ["internal"],
      // Jamais proposé d'office : l'utilisateur doit activer l'option « Tâches »
      // dans le menu « + ». Sans cela, le modèle fabrique un plan sur un simple
      // « Salut » et l'utilisateur se retrouve avec une liste de tâches qu'il n'a
      // jamais demandée.
      optIn: true,
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Structure un plan de travail réel avant d'exécuter quoi que ce soit : une liste ordonnée de tâches concrètes (2 à 8), chacune avec un intitulé clair commençant par un verbe à l'infinitif et un résultat attendu. À appeler EN PREMIER, avant tout autre outil, et seulement parce que l'utilisateur a activé l'option Tâches. Le plan s'affiche alors dans la timeline : il doit ensuite être exécuté tâche par tâche, sans s'arrêter sur un simple résumé.",
    id: "tasks",
    name: "Planifier les tâches",
    permissions: { default: "auto", readOnly: true },
  },
  text_stats: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Calcule des statistiques précises sur un texte (mots, caractères, lignes, phrases, temps de lecture estimé).",
    id: "text_stats",
    name: "Statistiques de texte",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  get_account_usage: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Consulte le forfait actif et l'état des quotas hebdomadaires/journaliers (Chat, Audio, Images, Stockage cloud).",
    id: "get_account_usage",
    name: "Forfait et consommation",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  get_usage_stats: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Analyse l'historique détaillé d'activité mAI (séries de jours, pic hebdomadaire, répartition Chat/Agent, modèles et outils les plus utilisés).",
    id: "get_usage_stats",
    name: "Statistiques d'activité",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  quizzly_profile: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Consulte le profil Quizzly de l'utilisateur (niveau, XP, série, cœurs, gemmes, ligue, matières).",
    id: "quizzly_profile",
    name: "Profil Quizzly",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  quizzly_stats: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Analyse les statistiques détaillées Quizzly (progression par matière, taux de réussite, succès débloqués, SRS).",
    id: "quizzly_stats",
    name: "Statistiques Quizzly",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  quizzly_quests: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Liste les quêtes Quizzly quotidiennes et hebdomadaires et leur avancement.",
    id: "quizzly_quests",
    name: "Quêtes Quizzly",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  quizzly_create_quiz: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Crée un quiz personnalisé dans Quizzly. Exige toujours l'approbation explicite de l'utilisateur.",
    id: "quizzly_create_quiz",
    name: "Créer un quiz Quizzly",
    permissions: {
      default: "ask",
      impact: "external_mutation",
      readOnly: false,
    },
  },
  vibe_stats: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Consulte les statistiques de compte et les dernières notifications sur Vibe.",
    id: "vibe_stats",
    name: "Statistiques Vibe",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  vibe_analytics: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Analyse l'audience, les meilleurs créneaux, formats, hashtags, comparaisons de périodes et activité DM sur Vibe.",
    id: "vibe_analytics",
    name: "Analytics Vibe",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  vibe_search: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Recherche des publications ou consulte les tendances hashtags sur Vibe.",
    id: "vibe_search",
    name: "Recherche et tendances Vibe",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  vibe_create_post: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Publie un post sur Vibe. Exige toujours l'approbation explicite de l'utilisateur.",
    id: "vibe_create_post",
    name: "Publier sur Vibe",
    permissions: {
      default: "ask",
      impact: "external_mutation",
      readOnly: false,
    },
  },
  vibe_send_message: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Envoie un message privé sur Vibe. Exige toujours l'approbation explicite de l'utilisateur.",
    id: "vibe_send_message",
    name: "Message privé Vibe",
    permissions: {
      default: "ask",
      impact: "external_mutation",
      readOnly: false,
    },
  },
  vibe_interact: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Like, favori, suivi ou suppression de post sur Vibe. Exige toujours l'approbation explicite.",
    id: "vibe_interact",
    name: "Interaction Vibe",
    permissions: {
      default: "ask",
      impact: "external_mutation",
      readOnly: false,
    },
  },
  list_notifications: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description: "Consulte les dernières notifications mAI et Vibe.",
    id: "list_notifications",
    name: "Notifications mAI & Vibe",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  list_agents: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Liste les modèles d'agents / bots personnalisés de l'utilisateur.",
    id: "list_agents",
    name: "Liste des agents",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  list_skills: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description: "Liste les Skills configurés par l'utilisateur dans mAI.",
    id: "list_skills",
    name: "Liste des Skills",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  list_planning: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description: "Liste les envois et tâches récurrentes mAI Planification.",
    id: "list_planning",
    name: "Liste des planifications",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  manage_planning: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Crée ou supprime un envoi planifié dans mAI Planification. Approbation explicite obligatoire.",
    id: "manage_planning",
    name: "Gérer la planification",
    permissions: {
      default: "ask",
      impact: "external_mutation",
      readOnly: false,
    },
  },
  list_search_alerts: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description: "Liste les alertes de veille automatiques mAI Search.",
    id: "list_search_alerts",
    name: "Alertes de veille Search",
    permissions: { default: "auto", impact: "read", readOnly: true },
  },
  manage_search_alerts: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Crée, met en pause ou supprime une veille mAI Search. Approbation explicite obligatoire.",
    id: "manage_search_alerts",
    name: "Gérer les veilles Search",
    permissions: {
      default: "ask",
      impact: "external_mutation",
      readOnly: false,
    },
  },
  mai_music: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Consulte le catalogue mAI Music, propose des mix, crée des playlists ou prépare la lecture dans le lecteur persistant.",
    id: "mai_music",
    name: "mAI Music",
    permissions: {
      default: "auto",
      impact: "read",
      readOnly: true,
    },
  },
  unit_format_converter: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Convertit avec exactitude unités physiques/données, JSON ↔ CSV, Base64/URL et couleurs HEX/RGB/HSL.",
    id: "unit_format_converter",
    name: "Convertisseur d'unités & formats",
    permissions: {
      default: "auto",
      impact: "read",
      readOnly: true,
    },
  },
  dev_toolbox: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Testeur Regex anti-ReDoS, explicateur CRON avec prochaines dates UTC, diff texte ligne par ligne et inspecteur JWT.",
    id: "dev_toolbox",
    name: "Boîte à outils Dev",
    permissions: {
      default: "auto",
      impact: "read",
      readOnly: true,
    },
  },
  data_table_analyzer: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Analyse statistique déterministe de tableaux JSON/CSV : profil de colonnes, filtres, tris et agrégations group-by.",
    id: "data_table_analyzer",
    name: "Analyse de tableaux JSON/CSV",
    permissions: {
      default: "auto",
      impact: "read",
      readOnly: true,
    },
  },
  markdown_toolbox: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Sommaire Markdown, extraction de liens/tableaux/blocs de code, génération de tableaux Markdown et nettoyage texte brut.",
    id: "markdown_toolbox",
    name: "Boîte à outils Markdown",
    permissions: {
      default: "auto",
      impact: "read",
      readOnly: true,
    },
  },
  http_network_toolbox: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Parsing/construction d'URL, explication des codes statut HTTP, calcul IPv4/CIDR et conversion cURL ↔ fetch hors ligne.",
    id: "http_network_toolbox",
    name: "Outils HTTP & réseau",
    permissions: {
      default: "auto",
      impact: "read",
      readOnly: true,
    },
  },
  schema_format_toolbox: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Validation JSON Schema (anti-ReDoS), inférence d'interfaces TypeScript depuis JSON et conversions JSON ↔ YAML ↔ TOML.",
    id: "schema_format_toolbox",
    name: "Schémas & formats (YAML/TOML/TS)",
    permissions: {
      default: "auto",
      impact: "read",
      readOnly: true,
    },
  },
  design_color_tools: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Contraste WCAG 2.1 AA/AAA avec suggestion de teinte accessible, harmonies chromatiques et échelles 50→950 en variables CSS.",
    id: "design_color_tools",
    name: "Couleurs & contraste WCAG",
    permissions: {
      default: "auto",
      impact: "read",
      readOnly: true,
    },
  },
  finance_calculator: {
    availability: {
      categories: ["internal"],
      requires: { tools: true },
      tiers: "all",
    },
    category: "internal",
    description:
      "Calculs exacts TVA (HT ↔ TTC), marges commerciales, intérêts composés, amortissement de prêt et répartition budgétaire.",
    id: "finance_calculator",
    name: "Calculatrice financière",
    permissions: {
      default: "auto",
      impact: "read",
      readOnly: true,
    },
  },
};

export const AGENT_TOOL_IDS = Object.keys(AGENT_TOOL_CATALOG);

/**
 * Outil de planification. Seul outil « opt-in » du catalogue : il n'entre dans
 * le plateau que si l'utilisateur a activé l'option « Tâches » du menu « + ».
 */
export const TASKS_TOOL_ID = "tasks";

export function getAgentToolMetadata(
  toolId: string
): AgentToolMetadata | undefined {
  return AGENT_TOOL_CATALOG[toolId];
}

// Variante stricte utilisée par les définitions d'outils : une métadonnée
// manquante est une erreur de développement, pas un cas d'exécution.
export function requireAgentToolMetadata(toolId: string): AgentToolMetadata {
  const metadata = AGENT_TOOL_CATALOG[toolId];
  if (!metadata) {
    throw new Error(
      `Métadonnées d'outil Agent manquantes pour « ${toolId} » : déclarez-les dans lib/agent/tools/catalog.ts.`
    );
  }
  return metadata;
}

export function isKnownAgentToolId(toolId: string): boolean {
  return toolId in AGENT_TOOL_CATALOG;
}

export function getAgentToolLabel(toolId: string): string {
  return AGENT_TOOL_CATALOG[toolId]?.name ?? toolId;
}

export function getAgentToolCategory(toolId: string): ToolCategory {
  return AGENT_TOOL_CATALOG[toolId]?.category ?? "internal";
}

export function listAgentToolMetadata(): AgentToolMetadata[] {
  return Object.values(AGENT_TOOL_CATALOG);
}
