// Fichier généré automatiquement depuis lib/plugins et lib/mcp-templates par scripts/sync-code-catalog.ts.
// Ne pas modifier manuellement : exécutez `pnpm exec tsx scripts/sync-code-catalog.ts` après toute mise à jour de lib/.

import type { MaiMcpTemplateCategory, MaiMcpTemplateCredential, MaiPluginCategory, MaiPluginTokenField } from "./sync.js"

export interface BundledPluginCatalogEntry {
  readonly author: string
  readonly category: string
  readonly categoryLabel: string
  readonly description: string
  readonly id: string
  readonly integration: {
    readonly fields: readonly MaiPluginTokenField[]
    readonly helpUrl: string
    readonly label: string
    readonly placeholder: string
    readonly providerId: string
  } | null
  readonly minTier?: string
  readonly name: string
  readonly permissions: {
    readonly allowedHosts?: readonly string[]
    readonly allowedTools?: readonly string[]
    readonly allowWrite?: boolean
    readonly requiresAuth?: boolean
    readonly network?: string
    readonly readsUserData?: boolean
    readonly writesUserData?: boolean
    readonly requiresApproval?: boolean
  }
  readonly tags: readonly string[]
  readonly tools: ReadonlyArray<{ readonly id: string; readonly description: string; readonly name: string }>
  readonly version: string
}

export interface BundledMcpTemplateEntry {
  readonly activation: string
  readonly author: string
  readonly authType: "none" | "api_key" | "bearer" | "oauth2" | "custom_headers"
  readonly category: string
  readonly categoryLabel: string
  readonly credentials: readonly MaiMcpTemplateCredential[]
  readonly description: string
  readonly docsUrl: string
  readonly id: string
  readonly minTier: "free" | "plus" | "pro" | "max"
  readonly name: string
  readonly oauthSupported: boolean
  readonly readOnly: boolean
  readonly requireApproval: "always_allow" | "ask_permission" | "write_only"
  readonly setupInstructions: readonly string[]
  readonly tags: readonly string[]
  readonly transport: "streamable_http" | "http" | "sse" | "stdio"
  readonly verifiedAt: string
}

export interface BundledSkillCategoryEntry {
  readonly id: string
  readonly label: string
  readonly name: string
}

export interface BundledSkillParameter {
  readonly name: string
  readonly description?: string
  readonly type?: string
  readonly required?: boolean
  readonly defaultValue?: string
  readonly enumValues?: readonly string[]
}

export interface BundledSkillTemplateEntry {
  readonly author: string
  readonly category: string
  readonly categoryLabel: string
  readonly color: string
  readonly description: string
  readonly icon: { readonly type: "lucide"; readonly name: string }
  readonly id: string
  readonly instructions: string
  readonly mcpServerNames: readonly string[]
  readonly minTier: "free" | "plus" | "pro" | "max"
  readonly name: string
  readonly parameters: readonly BundledSkillParameter[]
  readonly pluginIds: readonly string[]
  readonly strictMcp: boolean
  readonly tags: readonly string[]
  readonly tools: readonly string[]
}

export const MAI_CODE_PLUGIN_CATEGORIES: readonly MaiPluginCategory[] = [
  {
    "id": "dev",
    "label": "Développement",
    "name": "Développement"
  },
  {
    "id": "infra",
    "label": "Infrastructure & Cloud",
    "name": "Infrastructure & Cloud"
  },
  {
    "id": "productivite",
    "label": "Productivité & Projets",
    "name": "Productivité & Projets"
  },
  {
    "id": "communication",
    "label": "Communication",
    "name": "Communication"
  },
  {
    "id": "automation",
    "label": "Automatisation",
    "name": "Automatisation"
  },
  {
    "id": "finance",
    "label": "Finance & Devises",
    "name": "Finance & Devises"
  },
  {
    "id": "web",
    "label": "Web & Utilitaires",
    "name": "Web & Utilitaires"
  },
  {
    "id": "research",
    "label": "Recherche & Savoir",
    "name": "Recherche & Savoir"
  },
  {
    "id": "data",
    "label": "Données & Analytics",
    "name": "Données & Analytics"
  },
  {
    "id": "mobilite",
    "label": "Mobilité & Cartes",
    "name": "Mobilité & Cartes"
  },
  {
    "id": "culture",
    "label": "Culture & Médias",
    "name": "Culture & Médias"
  },
  {
    "id": "meteo",
    "label": "Météo & Environnement",
    "name": "Météo & Environnement"
  },
  {
    "id": "food",
    "label": "Alimentation",
    "name": "Alimentation"
  }
]

export const MAI_CODE_BUILTIN_PLUGINS: readonly BundledPluginCatalogEntry[] = [
  {
    "author": "mAI",
    "category": "productivite",
    "categoryLabel": "Productivité & Projets",
    "description": "Reliez Airtable par jeton personnel : l'IA liste vos bases, inspecte les schémas de tables, lit les enregistrements et peut créer une fiche dans l'Agent après approbation.",
    "id": "airtable",
    "integration": {
      "fields": [],
      "helpUrl": "https://airtable.com/create/tokens",
      "label": "Airtable",
      "placeholder": "Jeton personnel Airtable (pat…)",
      "providerId": "airtable"
    },
    "name": "Airtable",
    "permissions": {
      "network": "read-write",
      "readsUserData": true,
      "requiresApproval": true,
      "writesUserData": true
    },
    "tags": [
      "airtable",
      "base de données",
      "tableur",
      "crm",
      "jeton"
    ],
    "tools": [
      {
        "description": "Liste les bases Airtable accessibles au jeton connecté.",
        "id": "airtableListBases",
        "name": "Bases Airtable"
      },
      {
        "description": "Liste les tables et les champs d'une base Airtable.",
        "id": "airtableGetBaseSchema",
        "name": "Schéma d'une base Airtable"
      },
      {
        "description": "Lit les enregistrements d'une table Airtable, avec filtre ou limite.",
        "id": "airtableListRecords",
        "name": "Enregistrements Airtable"
      },
      {
        "description": "Crée un enregistrement dans une table Airtable (Agent uniquement, approbation requise).",
        "id": "airtableCreateRecord",
        "name": "Créer une fiche Airtable"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "research",
    "categoryLabel": "Recherche & Savoir",
    "description": "Recherchez et consultez les prépublications scientifiques d'arXiv (sans clé API) : informatique, IA, mathématiques, physique et biologie quantitative.",
    "id": "arxiv",
    "integration": null,
    "name": "arXiv",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "arxiv",
      "préprints",
      "recherche",
      "ia",
      "sciences",
      "public"
    ],
    "tools": [
      {
        "description": "Recherche des préprints arXiv par mots-clés, auteur ou catégorie.",
        "id": "arxivSearchPapers",
        "name": "Rechercher sur arXiv"
      },
      {
        "description": "Récupère les métadonnées et le résumé complet d'un article arXiv par son identifiant.",
        "id": "arxivGetPaper",
        "name": "Fiche préprint arXiv"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "productivite",
    "categoryLabel": "Productivité & Projets",
    "description": "Reliez Asana par jeton personnel : l'IA liste vos espaces et vos tâches. Dans l'Agent, avec votre accord, elle peut créer une tâche.",
    "id": "asana",
    "integration": {
      "fields": [],
      "helpUrl": "https://app.asana.com/0/my-apps",
      "label": "Asana",
      "placeholder": "Jeton d'accès personnel Asana",
      "providerId": "asana"
    },
    "name": "Asana",
    "permissions": {
      "network": "read-write",
      "readsUserData": true,
      "requiresApproval": true,
      "writesUserData": true
    },
    "tags": [
      "asana",
      "tâches",
      "projet",
      "productivité",
      "jeton"
    ],
    "tools": [
      {
        "description": "Liste les espaces de travail Asana du compte.",
        "id": "asanaListWorkspaces",
        "name": "Espaces Asana"
      },
      {
        "description": "Liste les tâches Asana assignées au compte dans un espace.",
        "id": "asanaListTasks",
        "name": "Mes tâches Asana"
      },
      {
        "description": "Crée une tâche Asana dans un espace de travail.",
        "id": "asanaCreateTask",
        "name": "Créer une tâche"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "data",
    "categoryLabel": "Données & Analytics",
    "description": "Données publiques sur les pays et indicateurs économiques et sociaux.",
    "id": "world-bank",
    "integration": null,
    "name": "Banque mondiale",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "pays",
      "indicateurs",
      "économie",
      "démographie",
      "données",
      "Banque mondiale"
    ],
    "tools": [
      {
        "description": "Pays, régions et niveaux de revenu.",
        "id": "listWorldBankCountries",
        "name": "Pays"
      },
      {
        "description": "Recherche des indicateurs Banque mondiale.",
        "id": "searchWorldBankIndicators",
        "name": "Indicateurs"
      },
      {
        "description": "Série d'un indicateur dans un pays.",
        "id": "getWorldBankSeries",
        "name": "Série chronologique"
      },
      {
        "description": "Compare un indicateur entre plusieurs pays.",
        "id": "compareWorldBankCountries",
        "name": "Comparer des pays"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "dev",
    "categoryLabel": "Développement",
    "description": "Valider, formater, minifier, comparer, explorer, extraire, aplatir, fusionner, projeter et décrire un document JSON. 100 % local, aucune donnée envoyée à l'extérieur.",
    "id": "json-toolbox",
    "integration": null,
    "name": "Boîte à outils JSON",
    "permissions": {
      "network": "none",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "json",
      "validation",
      "formatage",
      "diff",
      "requête",
      "transformation",
      "local"
    ],
    "tools": [
      {
        "description": "Valider, formater, minifier, comparer, explorer, extraire, aplatir, fusionner, projeter et décrire un JSON.",
        "id": "jsonToolbox",
        "name": "Boîte à outils JSON"
      }
    ],
    "version": "1.1.0"
  },
  {
    "author": "mAI",
    "category": "web",
    "categoryLabel": "Web & Utilitaires",
    "description": "Boîte à outils Web et développeur 100 % locale : analyser une URL, tester une regex, décoder un JWT, convertir en Base64/URL/SHA-256 et parser un CSV sans rien envoyer sur le réseau.",
    "id": "web-toolbox",
    "integration": null,
    "name": "Boîte à outils Web",
    "permissions": {
      "network": "none",
      "readsUserData": false,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "url",
      "regex",
      "jwt",
      "base64",
      "hash",
      "csv",
      "local",
      "web"
    ],
    "tools": [
      {
        "description": "Analyse et normalise une URL (protocole, hôte, chemin, paramètres de requête, ancre) ou modifie ses paramètres.",
        "id": "webParseUrl",
        "name": "Analyser une URL"
      },
      {
        "description": "Teste une expression régulière JavaScript sur un texte borné et retourne les correspondances et groupes.",
        "id": "webTestRegex",
        "name": "Tester une regex"
      },
      {
        "description": "Décode localement l'en-tête et le payload d'un jeton JWT (sans vérification de signature).",
        "id": "webInspectJwt",
        "name": "Inspecter un JWT"
      },
      {
        "description": "Encode/décode Base64, Base64URL, URL-encoding et calcule une empreinte SHA-256/SHA-512.",
        "id": "webCodec",
        "name": "Encodage & Hash"
      },
      {
        "description": "Parse un texte CSV/TSV en tableau structuré avec détection des colonnes et comptage de lignes.",
        "id": "webParseCsv",
        "name": "Parser un CSV"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "web",
    "categoryLabel": "Web & Utilitaires",
    "description": "Reliez Brave Search par jeton d'abonnement : l'IA interroge le web et les actualités. L'API ne publie rien.",
    "id": "brave",
    "integration": {
      "fields": [],
      "helpUrl": "https://api-dashboard.search.brave.com/app/keys",
      "label": "Brave Search",
      "placeholder": "Jeton d'abonnement Brave Search",
      "providerId": "brave"
    },
    "name": "Brave Search",
    "permissions": {
      "network": "read-only",
      "readsUserData": true,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "brave",
      "recherche",
      "actualités",
      "web",
      "jeton"
    ],
    "tools": [
      {
        "description": "Recherche web Brave : titres, adresses et extraits.",
        "id": "braveWebSearch",
        "name": "Recherche web Brave"
      },
      {
        "description": "Actualités Brave pour une requête.",
        "id": "braveNewsSearch",
        "name": "Actualités Brave"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "communication",
    "categoryLabel": "Communication",
    "description": "Reliez Brevo par clé API : l'IA liste vos contacts et vos listes. Dans l'Agent, avec votre accord, elle peut envoyer un e-mail texte à un seul destinataire.",
    "id": "brevo",
    "integration": {
      "fields": [],
      "helpUrl": "https://app.brevo.com/settings/keys/api",
      "label": "Brevo",
      "placeholder": "Clé API Brevo",
      "providerId": "brevo"
    },
    "name": "Brevo",
    "permissions": {
      "network": "read-write",
      "readsUserData": true,
      "requiresApproval": true,
      "writesUserData": true
    },
    "tags": [
      "brevo",
      "e-mail",
      "contacts",
      "listes",
      "jeton"
    ],
    "tools": [
      {
        "description": "Liste des contacts Brevo récents.",
        "id": "brevoListContacts",
        "name": "Contacts Brevo"
      },
      {
        "description": "Liste des listes de contacts Brevo.",
        "id": "brevoListLists",
        "name": "Listes Brevo"
      },
      {
        "description": "Envoie un e-mail texte Brevo à un seul destinataire, depuis une adresse déjà vérifiée.",
        "id": "brevoSendEmail",
        "name": "Envoyer un e-mail"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "infra",
    "categoryLabel": "Infrastructure & Cloud",
    "description": "Reliez Cloudflare par jeton d'API : l'IA liste vos zones, inspecte leur état, leurs enregistrements DNS et vos Workers. Le plugin ne modifie ni le DNS ni le cache.",
    "id": "cloudflare",
    "integration": {
      "fields": [],
      "helpUrl": "https://dash.cloudflare.com/profile/api-tokens",
      "label": "Cloudflare",
      "placeholder": "Jeton d'API Cloudflare",
      "providerId": "cloudflare"
    },
    "name": "Cloudflare",
    "permissions": {
      "network": "read-only",
      "readsUserData": true,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "cloudflare",
      "dns",
      "zones",
      "workers",
      "jeton"
    ],
    "tools": [
      {
        "description": "Liste les zones Cloudflare visibles avec le jeton.",
        "id": "cloudflareListZones",
        "name": "Zones Cloudflare"
      },
      {
        "description": "Détail d'une zone Cloudflare (plan, serveurs DNS, état).",
        "id": "cloudflareGetZone",
        "name": "Détail d'une zone Cloudflare"
      },
      {
        "description": "Liste les enregistrements DNS d'une zone Cloudflare.",
        "id": "cloudflareListDnsRecords",
        "name": "DNS Cloudflare"
      },
      {
        "description": "Liste les scripts Cloudflare Workers d'un compte.",
        "id": "cloudflareListWorkers",
        "name": "Workers Cloudflare"
      }
    ],
    "version": "1.1.0"
  },
  {
    "author": "mAI",
    "category": "research",
    "categoryLabel": "Recherche & Savoir",
    "description": "Métadonnées ouvertes de publications scientifiques, DOI et revues.",
    "id": "crossref",
    "integration": null,
    "name": "Crossref",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "science",
      "recherche",
      "publications",
      "DOI",
      "revues",
      "articles"
    ],
    "tools": [
      {
        "description": "Recherche bibliographique Crossref.",
        "id": "searchPublications",
        "name": "Rechercher des publications"
      },
      {
        "description": "Métadonnées d'une publication par DOI.",
        "id": "getPublicationByDoi",
        "name": "Chercher un DOI"
      },
      {
        "description": "Publications Crossref associées à un auteur.",
        "id": "searchAuthorPublications",
        "name": "Publications d'un auteur"
      },
      {
        "description": "Recherche des journaux et revues académiques.",
        "id": "searchJournals",
        "name": "Rechercher des revues"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "communication",
    "categoryLabel": "Communication",
    "description": "Collez le jeton de votre bot Discord : l'IA lit son profil, les serveurs où il est invité, les salons et les messages, et — dans l'Agent, avec votre accord — y envoie un message.",
    "id": "discord",
    "integration": {
      "fields": [],
      "helpUrl": "https://discord.com/developers/applications",
      "label": "Discord",
      "placeholder": "Jeton de bot Discord",
      "providerId": "discord"
    },
    "name": "Discord",
    "permissions": {
      "network": "read-write",
      "readsUserData": true,
      "requiresApproval": true,
      "writesUserData": true
    },
    "tags": [
      "discord",
      "communauté",
      "serveur",
      "salon",
      "messages",
      "gaming",
      "jeton",
      "bot"
    ],
    "tools": [
      {
        "description": "Profil du bot Discord connecté : nom affiché et identifiant.",
        "id": "discordProfile",
        "name": "Mon profil Discord"
      },
      {
        "description": "Liste les serveurs Discord où le bot connecté est présent.",
        "id": "discordListGuilds",
        "name": "Mes serveurs Discord"
      },
      {
        "description": "Liste les salons textuels d'un serveur Discord accessible au bot connecté.",
        "id": "discordListChannels",
        "name": "Salons d'un serveur"
      },
      {
        "description": "Lit les derniers messages d'un salon Discord accessible au bot connecté.",
        "id": "discordReadMessages",
        "name": "Lire un salon Discord"
      },
      {
        "description": "Envoie un message dans un salon Discord, sous l'identité du bot connecté.",
        "id": "discordSendMessage",
        "name": "Envoyer un message Discord"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "dev",
    "categoryLabel": "Développement",
    "description": "Reliez Docker Hub par identifiant et jeton personnel : l'IA liste vos dépôts et leurs étiquettes. Dans l'Agent, avec votre accord, elle peut créer un dépôt privé.",
    "id": "dockerhub",
    "integration": {
      "fields": [
        {
          "key": "username",
          "label": "Identifiant Docker Hub",
          "placeholder": "mon-utilisateur",
          "secret": false
        }
      ],
      "helpUrl": "https://app.docker.com/settings/personal-access-tokens",
      "label": "Docker Hub",
      "placeholder": "Jeton d'accès personnel Docker Hub",
      "providerId": "dockerhub"
    },
    "name": "Docker Hub",
    "permissions": {
      "network": "read-write",
      "readsUserData": true,
      "requiresApproval": true,
      "writesUserData": true
    },
    "tags": [
      "docker",
      "images",
      "dépôts",
      "conteneurs",
      "jeton"
    ],
    "tools": [
      {
        "description": "Liste les dépôts Docker Hub du compte connecté.",
        "id": "dockerListRepos",
        "name": "Dépôts Docker Hub"
      },
      {
        "description": "Liste les étiquettes d'un dépôt Docker Hub du compte.",
        "id": "dockerListTags",
        "name": "Étiquettes d'une image"
      },
      {
        "description": "Crée un dépôt Docker Hub privé sur le compte connecté.",
        "id": "dockerCreateRepo",
        "name": "Créer un dépôt privé"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "data",
    "categoryLabel": "Données & Analytics",
    "description": "Données et métadonnées publiques des statistiques européennes d’Eurostat, avec comparaison de pays sur un indicateur.",
    "id": "eurostat",
    "integration": null,
    "name": "Eurostat",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "eurostat",
      "Europe",
      "statistiques",
      "données",
      "économie",
      "démographie",
      "comparaison"
    ],
    "tools": [
      {
        "description": "Observations Eurostat bornées pour un jeu et des filtres, avec détail des dimensions réductible.",
        "id": "getEurostatData",
        "name": "Lire des données"
      },
      {
        "description": "Nom, description, couverture et licence d’un jeu Eurostat.",
        "id": "getEurostatDatasetMetadata",
        "name": "Métadonnées d’un jeu"
      },
      {
        "description": "Compare un indicateur Eurostat entre deux à dix pays, avec rang et écart au leader.",
        "id": "compareEurostatCountries",
        "name": "Comparer des pays"
      }
    ],
    "version": "1.1.0"
  },
  {
    "author": "mAI",
    "category": "finance",
    "categoryLabel": "Finance & Devises",
    "description": "Reliez ExchangeRate-API par clé : l'IA lit les derniers taux et convertit un montant. Elle ne passe aucun ordre.",
    "id": "exchange-rate",
    "integration": {
      "fields": [],
      "helpUrl": "https://www.exchangerate-api.com/docs/overview",
      "label": "ExchangeRate-API",
      "placeholder": "Clé API ExchangeRate",
      "providerId": "exchange-rate"
    },
    "name": "ExchangeRate-API",
    "permissions": {
      "network": "read-only",
      "readsUserData": true,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "change",
      "devise",
      "taux",
      "conversion",
      "jeton"
    ],
    "tools": [
      {
        "description": "Derniers taux de change pour une devise de base.",
        "id": "exchangeLatestRates",
        "name": "Taux de change"
      },
      {
        "description": "Convertit un montant d'une devise vers une autre.",
        "id": "exchangeConvert",
        "name": "Convertir un montant"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "dev",
    "categoryLabel": "Développement",
    "description": "Connectez votre compte GitHub par jeton personnel (PAT) : l'IA lit vos dépôts — privés compris —, explore l'arborescence, les branches, commits, issues et pull requests, recherche du code, et peut, avec votre accord dans l'Agent, ouvrir une issue, commenter ou créer une pull request.",
    "id": "github",
    "integration": {
      "fields": [],
      "helpUrl": "https://github.com/settings/tokens?type=beta",
      "label": "GitHub",
      "placeholder": "Jeton personnel GitHub (github_pat_… ou ghp_…)",
      "providerId": "github"
    },
    "name": "GitHub",
    "permissions": {
      "network": "read-write",
      "readsUserData": true,
      "requiresApproval": true,
      "writesUserData": true
    },
    "tags": [
      "github",
      "dépôt",
      "code",
      "issue",
      "pull request",
      "commits",
      "branches",
      "git",
      "jeton",
      "développeur"
    ],
    "tools": [
      {
        "description": "Liste les dépôts de votre compte, privés inclus, filtrables par nom et paginés.",
        "id": "getGithubRepositories",
        "name": "Mes dépôts GitHub"
      },
      {
        "description": "Détail d'un dépôt : description, étoiles, forks, licence, branche par défaut.",
        "id": "getGithubRepositoryDetails",
        "name": "Détail d'un dépôt"
      },
      {
        "description": "Recherche des dépôts publics ou accessibles sur GitHub par mots-clés.",
        "id": "searchGithubRepositories",
        "name": "Rechercher des dépôts GitHub"
      },
      {
        "description": "Recherche globale d'issues et pull requests GitHub par mots-clés, avec état et pagination.",
        "id": "searchGithubIssues",
        "name": "Rechercher des issues GitHub"
      },
      {
        "description": "Recherche des occurrences de code sur GitHub (dans un dépôt ou globalement).",
        "id": "searchGithubCode",
        "name": "Rechercher du code GitHub"
      },
      {
        "description": "Liste les branches d'un dépôt GitHub.",
        "id": "listGithubBranches",
        "name": "Branches d'un dépôt"
      },
      {
        "description": "Liste les derniers commits d'un dépôt GitHub, sur la branche choisie.",
        "id": "listGithubCommits",
        "name": "Commits d'un dépôt"
      },
      {
        "description": "Liste les fichiers et dossiers d'un répertoire dans un dépôt GitHub.",
        "id": "listGithubDirectory",
        "name": "Arborescence d'un dépôt"
      },
      {
        "description": "Liste les issues d'un dépôt, pull requests exclues.",
        "id": "listGithubIssues",
        "name": "Issues d'un dépôt"
      },
      {
        "description": "Récupère une issue ou pull request précise avec son corps complet.",
        "id": "getGithubIssue",
        "name": "Détail d'une issue"
      },
      {
        "description": "Lit les commentaires d'une issue ou pull request GitHub.",
        "id": "listGithubIssueComments",
        "name": "Commentaires d'une issue"
      },
      {
        "description": "Liste les pull requests d'un dépôt et leur branche source.",
        "id": "listGithubPullRequests",
        "name": "Pull requests d'un dépôt"
      },
      {
        "description": "Lit un fichier dans un dépôt, sur la branche choisie, sortie plafonnée.",
        "id": "readGithubFile",
        "name": "Lire un fichier du dépôt"
      },
      {
        "description": "Ouvre une issue dans un dépôt.",
        "id": "createGithubIssue",
        "name": "Créer une issue"
      },
      {
        "description": "Ajoute un commentaire à une issue ou une pull request.",
        "id": "commentGithubIssue",
        "name": "Commenter une issue"
      },
      {
        "description": "Ouvre une pull request entre deux branches.",
        "id": "createGithubPullRequest",
        "name": "Ouvrir une pull request"
      },
      {
        "description": "Détail complet d'une pull request (statut, branches, fichiers, auteurs).",
        "id": "getGithubPullRequest",
        "name": "Détail d'une PR"
      },
      {
        "description": "Diff unifié borné d'une pull request GitHub.",
        "id": "getGithubPullRequestDiff",
        "name": "Diff d'une PR"
      },
      {
        "description": "Checks CI (statut et conclusion) du dernier commit d'une PR.",
        "id": "listGithubPullRequestChecks",
        "name": "Checks d'une PR"
      },
      {
        "description": "Revues et validations d'une pull request GitHub.",
        "id": "listGithubPullRequestReviews",
        "name": "Revues d'une PR"
      },
      {
        "description": "Liste les releases d'un dépôt GitHub.",
        "id": "listGithubReleases",
        "name": "Releases d'un dépôt"
      },
      {
        "description": "Lit le détail et les notes d'une release GitHub par tag.",
        "id": "getGithubRelease",
        "name": "Détail d'une release"
      },
      {
        "description": "Liste les workflows GitHub Actions d'un dépôt.",
        "id": "listGithubWorkflows",
        "name": "Workflows Actions"
      },
      {
        "description": "Liste les exécutions récentes GitHub Actions d'un dépôt.",
        "id": "listGithubWorkflowRuns",
        "name": "Runs Actions"
      },
      {
        "description": "Liste les jobs et étapes d'une exécution GitHub Actions.",
        "id": "listGithubWorkflowJobs",
        "name": "Jobs d'un run Actions"
      },
      {
        "description": "Extrait les derniers logs bornés d'un job GitHub Actions.",
        "id": "getGithubWorkflowLogs",
        "name": "Logs d'un job Actions"
      }
    ],
    "version": "1.3.0"
  },
  {
    "author": "mAI",
    "category": "dev",
    "categoryLabel": "Développement",
    "description": "Lecture seule des projets, issues, releases et fichiers publics GitLab.",
    "id": "gitlab-public",
    "integration": null,
    "name": "GitLab public",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "gitlab",
      "code",
      "projet",
      "issues",
      "releases",
      "développement"
    ],
    "tools": [
      {
        "description": "Résumé public d’un projet GitLab.",
        "id": "getGitlabProjectSummary",
        "name": "Résumé d’un projet"
      },
      {
        "description": "Issues publiques récentes d’un projet GitLab.",
        "id": "listGitlabIssues",
        "name": "Issues"
      },
      {
        "description": "Releases publiques d’un projet GitLab.",
        "id": "listGitlabReleases",
        "name": "Releases"
      },
      {
        "description": "Lit un fichier texte d’un projet GitLab public.",
        "id": "readGitlabFile",
        "name": "Lire un fichier"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "productivite",
    "categoryLabel": "Productivité & Projets",
    "description": "Connexion Google unique avec trois services activables séparément (consentement incrémental) : Gmail (lecture et brouillons uniquement), Google Agenda et Google Drive.",
    "id": "google",
    "integration": {
      "fields": [],
      "helpUrl": "https://console.cloud.google.com/apis/credentials",
      "label": "Google",
      "placeholder": "Connexion OAuth Google",
      "providerId": "google"
    },
    "name": "Google",
    "permissions": {
      "network": "read-write",
      "readsUserData": true,
      "requiresApproval": true,
      "writesUserData": true
    },
    "tags": [
      "google",
      "gmail",
      "agenda",
      "calendar",
      "drive",
      "oauth",
      "productivité"
    ],
    "tools": [
      {
        "description": "Recherche des e-mails dans Gmail (métadonnées et extraits bornés).",
        "id": "gmailSearchMessages",
        "name": "Chercher dans Gmail"
      },
      {
        "description": "Lit un fil de discussion Gmail et liste ses pièces jointes.",
        "id": "gmailGetThread",
        "name": "Lire un fil Gmail"
      },
      {
        "description": "Liste les pièces jointes d'un message Gmail.",
        "id": "gmailListAttachments",
        "name": "Pièces jointes Gmail"
      },
      {
        "description": "Crée un brouillon Gmail sans jamais l'envoyer.",
        "id": "gmailCreateDraft",
        "name": "Créer un brouillon Gmail"
      },
      {
        "description": "Met à jour un brouillon Gmail existant sans l'envoyer.",
        "id": "gmailUpdateDraft",
        "name": "Modifier un brouillon Gmail"
      },
      {
        "description": "Liste les agendas Google du compte.",
        "id": "calendarListCalendars",
        "name": "Agendas Google"
      },
      {
        "description": "Liste les événements d'un agenda Google sur une période.",
        "id": "calendarListEvents",
        "name": "Événements Agenda"
      },
      {
        "description": "Consulte les créneaux occupés/libres de l'agenda principal.",
        "id": "calendarFindFreeSlots",
        "name": "Disponibilités Agenda"
      },
      {
        "description": "Crée un événement Google Agenda avec approbation.",
        "id": "calendarCreateEvent",
        "name": "Créer un événement"
      },
      {
        "description": "Modifie un événement Google Agenda avec approbation.",
        "id": "calendarUpdateEvent",
        "name": "Modifier un événement"
      },
      {
        "description": "Recherche des fichiers dans Google Drive.",
        "id": "driveSearchFiles",
        "name": "Chercher dans Drive"
      },
      {
        "description": "Lit les métadonnées d'un fichier Google Drive.",
        "id": "driveGetFileMetadata",
        "name": "Métadonnées Drive"
      },
      {
        "description": "Lit le contenu textuel borné d'un fichier Drive/Docs/Sheets.",
        "id": "driveReadFile",
        "name": "Lire un fichier Drive"
      },
      {
        "description": "Crée un fichier texte/Markdown sur Google Drive sans partage externe.",
        "id": "driveCreateFile",
        "name": "Créer un fichier Drive"
      },
      {
        "description": "Met à jour un fichier texte Drive existant.",
        "id": "driveUpdateFile",
        "name": "Mettre à jour un fichier Drive"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "mobilite",
    "categoryLabel": "Mobilité & Cartes",
    "description": "Reliez Google Maps par clé API : l'IA géocode un lieu, retrouve une adresse, cherche un endroit et calcule un itinéraire. Elle ne modifie aucune carte.",
    "id": "google-maps",
    "integration": {
      "fields": [],
      "helpUrl": "https://console.cloud.google.com/apis/credentials",
      "label": "Google Maps",
      "placeholder": "Clé API Google Maps",
      "providerId": "google-maps"
    },
    "name": "Google Maps",
    "permissions": {
      "network": "read-only",
      "readsUserData": true,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "google",
      "maps",
      "géocodage",
      "itinéraire",
      "clé"
    ],
    "tools": [
      {
        "description": "Transforme une adresse ou un lieu en coordonnées Google Maps.",
        "id": "mapsGeocode",
        "name": "Géocoder un lieu"
      },
      {
        "description": "Transforme des coordonnées en adresse Google Maps.",
        "id": "mapsReverseGeocode",
        "name": "Adresse depuis des coordonnées"
      },
      {
        "description": "Recherche de lieux Google Maps à partir d'un texte.",
        "id": "mapsSearchPlaces",
        "name": "Chercher un lieu"
      },
      {
        "description": "Itinéraire routier Google Maps entre deux points.",
        "id": "mapsDirections",
        "name": "Itinéraire routier"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "dev",
    "categoryLabel": "Développement",
    "description": "Veille tech et discussions développeurs depuis Hacker News (stories en tendance, recherche Algolia et fils).",
    "id": "hackernews",
    "integration": null,
    "name": "Hacker News",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "veille",
      "tech",
      "dev",
      "actualités",
      "startups"
    ],
    "tools": [
      {
        "description": "Récupère les articles actuellement en une de Hacker News.",
        "id": "getHackerNewsFrontPage",
        "name": "Une de Hacker News"
      },
      {
        "description": "Recherche des discussions, annonces et articles techniques sur Hacker News.",
        "id": "searchHackerNews",
        "name": "Rechercher sur Hacker News"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "research",
    "categoryLabel": "Recherche & Savoir",
    "description": "Reliez Hugging Face via OAuth 2.0 (+ PKCE) ou jeton personnel (hf_…), ou explorez librement le Hub public : modèles, datasets, Spaces privés et publics, licences et fiches détaillées en lecture seule.",
    "id": "huggingface",
    "integration": {
      "fields": [],
      "helpUrl": "https://huggingface.co/settings/tokens",
      "label": "Hugging Face",
      "placeholder": "Jeton d'accès Hugging Face (hf_…)",
      "providerId": "huggingface"
    },
    "name": "Hugging Face",
    "permissions": {
      "network": "read-only",
      "readsUserData": true,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "huggingface",
      "modèles",
      "datasets",
      "spaces",
      "ia",
      "machine learning",
      "oauth",
      "jeton"
    ],
    "tools": [
      {
        "description": "Lit le profil et les organisations du compte Hugging Face connecté.",
        "id": "huggingfaceWhoAmI",
        "name": "Profil Hugging Face"
      },
      {
        "description": "Liste les modèles, datasets ou Spaces du compte Hugging Face connecté (y compris privés).",
        "id": "huggingfaceListMyRepos",
        "name": "Mes dépôts Hugging Face"
      },
      {
        "description": "Recherche des modèles Hugging Face par nom, auteur, tâche ou bibliothèque.",
        "id": "searchHuggingFaceModels",
        "name": "Rechercher des modèles"
      },
      {
        "description": "Recherche des jeux de données Hugging Face.",
        "id": "searchHuggingFaceDatasets",
        "name": "Rechercher des datasets"
      },
      {
        "description": "Fiche détaillée d'un modèle Hugging Face : tâche, bibliothèque, licence, tags et fichiers.",
        "id": "getHuggingFaceModel",
        "name": "Fiche d'un modèle"
      }
    ],
    "version": "1.1.0"
  },
  {
    "author": "mAI",
    "category": "productivite",
    "categoryLabel": "Productivité & Projets",
    "description": "Reliez Jira Cloud par e-mail, site et jeton d'API : l'IA liste vos projets et cherche des tickets. Dans l'Agent, avec votre accord, elle peut en créer un.",
    "id": "jira",
    "integration": {
      "fields": [
        {
          "key": "email",
          "label": "Adresse e-mail Atlassian",
          "placeholder": "vous@exemple.com",
          "secret": false
        },
        {
          "key": "site",
          "label": "Site Jira",
          "placeholder": "exemple.atlassian.net",
          "secret": false
        }
      ],
      "helpUrl": "https://id.atlassian.com/manage-profile/security/api-tokens",
      "label": "Jira",
      "placeholder": "Jeton d'API Atlassian",
      "providerId": "jira"
    },
    "name": "Jira",
    "permissions": {
      "network": "read-write",
      "readsUserData": true,
      "requiresApproval": true,
      "writesUserData": true
    },
    "tags": [
      "jira",
      "atlassian",
      "tickets",
      "projet",
      "jeton"
    ],
    "tools": [
      {
        "description": "Liste les projets Jira Cloud du site connecté.",
        "id": "jiraListProjects",
        "name": "Projets Jira"
      },
      {
        "description": "Cherche des tickets Jira avec une requête JQL courte.",
        "id": "jiraSearchIssues",
        "name": "Chercher des tickets"
      },
      {
        "description": "Crée un ticket Jira dans un projet du site connecté.",
        "id": "jiraCreateIssue",
        "name": "Créer un ticket"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "productivite",
    "categoryLabel": "Productivité & Projets",
    "description": "Jours fériés français calculés localement et calendrier des jours fériés internationaux.",
    "id": "fr-holidays",
    "integration": null,
    "name": "Jours fériés internationaux",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "calendrier",
      "jours fériés",
      "ponts",
      "planification",
      "france"
    ],
    "tools": [
      {
        "description": "Jours fériés français et jours ouvrés calculés localement.",
        "id": "frHolidays",
        "name": "Jours fériés français"
      },
      {
        "description": "Lister les jours fériés d'un pays pour une année.",
        "id": "internationalHolidays",
        "name": "Jours fériés par pays"
      },
      {
        "description": "Vérifier si une date précise est un jour férié national.",
        "id": "isPublicHoliday",
        "name": "Vérifier une date"
      },
      {
        "description": "Trouver les week-ends prolongés d'un pays pour une année.",
        "id": "getHolidayLongWeekends",
        "name": "Week-ends prolongés"
      },
      {
        "description": "Lister les pays servis par la source des jours fériés.",
        "id": "listHolidayCountries",
        "name": "Pays pris en charge"
      }
    ],
    "version": "1.1.0"
  },
  {
    "author": "mAI",
    "category": "dev",
    "categoryLabel": "Développement",
    "description": "Reliez Linear via OAuth 2.0 (+ PKCE) ou clé API personnelle : l'IA liste vos équipes, lit et recherche vos issues, et peut créer un ticket dans l'Agent après votre approbation.",
    "id": "linear",
    "integration": {
      "fields": [],
      "helpUrl": "https://linear.app/settings/account/security",
      "label": "Linear",
      "placeholder": "Clé API personnelle Linear",
      "providerId": "linear"
    },
    "name": "Linear",
    "permissions": {
      "network": "read-write",
      "readsUserData": true,
      "requiresApproval": true,
      "writesUserData": true
    },
    "tags": [
      "linear",
      "issues",
      "roadmap",
      "projet",
      "oauth",
      "jeton"
    ],
    "tools": [
      {
        "description": "Liste les équipes Linear du compte.",
        "id": "linearListTeams",
        "name": "Équipes Linear"
      },
      {
        "description": "Liste les issues Linear récentes, filtrables par un mot du titre.",
        "id": "linearListIssues",
        "name": "Issues Linear"
      },
      {
        "description": "Lit le détail complet d'une issue Linear (description, priorité, assigné, état).",
        "id": "linearGetIssue",
        "name": "Détail d'une issue Linear"
      },
      {
        "description": "Crée une issue Linear dans une équipe (Agent uniquement, approbation requise).",
        "id": "linearCreateIssue",
        "name": "Créer une issue Linear"
      }
    ],
    "version": "1.1.0"
  },
  {
    "author": "mAI",
    "category": "automation",
    "categoryLabel": "Automatisation",
    "description": "Reliez Make par jeton d'API et zone (eu1, eu2, us1 ou us2) : l'IA liste vos organisations et vos scénarios. Dans l'Agent, avec votre accord, elle peut exécuter un scénario déjà actif.",
    "id": "make",
    "integration": {
      "fields": [
        {
          "key": "zone",
          "label": "Zone",
          "placeholder": "eu1, eu2, us1 ou us2",
          "secret": false
        }
      ],
      "helpUrl": "https://developers.make.com/api-documentation/authentication",
      "label": "Make",
      "placeholder": "Jeton d'API Make",
      "providerId": "make"
    },
    "name": "Make",
    "permissions": {
      "network": "read-write",
      "readsUserData": true,
      "requiresApproval": true,
      "writesUserData": true
    },
    "tags": [
      "make",
      "integromat",
      "scénarios",
      "automatisation",
      "jeton"
    ],
    "tools": [
      {
        "description": "Liste les organisations Make de la zone connectée.",
        "id": "makeListOrganizations",
        "name": "Organisations Make"
      },
      {
        "description": "Liste les scénarios Make d'une organisation.",
        "id": "makeListScenarios",
        "name": "Scénarios Make"
      },
      {
        "description": "Exécute un scénario Make déjà actif. Les entrées obligatoires du scénario ne sont pas envoyées.",
        "id": "makeRunScenario",
        "name": "Exécuter un scénario"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "mobilite",
    "categoryLabel": "Mobilité & Cartes",
    "description": "Reliez Mapbox par jeton d'accès : l'IA géocode des lieux et calcule un itinéraire routier. Elle ne modifie aucune carte.",
    "id": "mapbox",
    "integration": {
      "fields": [],
      "helpUrl": "https://account.mapbox.com/access-tokens/",
      "label": "Mapbox",
      "placeholder": "Jeton d'accès Mapbox",
      "providerId": "mapbox"
    },
    "name": "Mapbox",
    "permissions": {
      "network": "read-only",
      "readsUserData": true,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "mapbox",
      "carte",
      "géocodage",
      "itinéraire",
      "jeton"
    ],
    "tools": [
      {
        "description": "Transforme une adresse ou un lieu en coordonnées Mapbox.",
        "id": "mapboxGeocode",
        "name": "Géocoder un lieu"
      },
      {
        "description": "Transforme des coordonnées en lieu Mapbox.",
        "id": "mapboxReverseGeocode",
        "name": "Lieu depuis des coordonnées"
      },
      {
        "description": "Itinéraire routier Mapbox entre deux points.",
        "id": "mapboxDirections",
        "name": "Itinéraire routier"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "meteo",
    "categoryLabel": "Météo & Environnement",
    "description": "Météo actuelle et prévisions de 1 à 7 jours pour une ville ou des coordonnées, en Celsius ou Fahrenheit, avec historique, unités de vent au choix et comparaison de villes.",
    "id": "weather",
    "integration": null,
    "name": "Météo",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "météo",
      "prévisions",
      "climat",
      "température",
      "vent",
      "comparaison"
    ],
    "tools": [
      {
        "description": "Météo actuelle et prévisions pour une ville ou des coordonnées, avec résumé et lever/coucher du soleil.",
        "id": "getWeather",
        "name": "Météo"
      },
      {
        "description": "Comparaison de la météo actuelle de deux à cinq villes, avec classement.",
        "id": "compareWeather",
        "name": "Comparer des villes"
      }
    ],
    "version": "1.2.0"
  },
  {
    "author": "mAI",
    "category": "mobilite",
    "categoryLabel": "Mobilité & Cartes",
    "description": "Explore les données publiques françaises de transports en commun, mobilité partagée, vélo, recharge électrique, stationnement et trafic ; affiche les sources et leur fraîcheur.",
    "id": "mobilite-fr",
    "integration": null,
    "name": "Mobilité France",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "mobilité",
      "transport",
      "vélo",
      "trottinette",
      "recharge électrique",
      "stationnement",
      "trafic",
      "covoiturage",
      "données publiques"
    ],
    "tools": [
      {
        "description": "Recherche des jeux de données publics par lieu, mode et disponibilité du temps réel.",
        "id": "searchMobilityDatasets",
        "name": "Trouver des données mobilité"
      },
      {
        "description": "Affiche les ressources, formats et dates de mise à jour d’un jeu de données du PAN.",
        "id": "getMobilityDatasetDetails",
        "name": "Détails d’un jeu mobilité"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "culture",
    "categoryLabel": "Culture & Médias",
    "description": "Encyclopédie musicale ouverte : artistes, albums, enregistrements, labels et dates de sortie.",
    "id": "musicbrainz",
    "integration": null,
    "name": "MusicBrainz",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "musique",
      "artistes",
      "albums",
      "discographie",
      "labels"
    ],
    "tools": [
      {
        "description": "Recherche des artistes et groupes sur MusicBrainz.",
        "id": "searchMusicArtists",
        "name": "Rechercher des artistes"
      },
      {
        "description": "Recherche des albums et sorties musicales sur MusicBrainz.",
        "id": "searchMusicReleases",
        "name": "Rechercher des albums"
      },
      {
        "description": "Recherche des enregistrements et morceaux avec durée et artistes.",
        "id": "searchMusicRecordings",
        "name": "Rechercher des titres"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "research",
    "categoryLabel": "Recherche & Savoir",
    "description": "Archives publiques de la NASA : médiathèque spatiale (images/vidéos) et actualités astronomiques.",
    "id": "nasa",
    "integration": null,
    "name": "NASA Espace",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "espace",
      "astronomie",
      "nasa",
      "planètes",
      "science"
    ],
    "tools": [
      {
        "description": "Recherche photos, missions et archives publiques dans la bibliothèque NASA.",
        "id": "searchNasaLibrary",
        "name": "Rechercher la médiathèque NASA"
      },
      {
        "description": "Récupère l'image astronomique du jour (APOD) de la NASA et son explication.",
        "id": "getNasaApod",
        "name": "Image astronomique du jour"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "infra",
    "categoryLabel": "Infrastructure & Cloud",
    "description": "Reliez Neon par clé API : l'IA liste vos projets, branches, bases de données, endpoints compute et opérations récentes. Dans l'Agent, avec votre accord, elle peut créer une branche, ce qui peut consommer du calcul.",
    "id": "neon",
    "integration": {
      "fields": [],
      "helpUrl": "https://console.neon.tech/app/settings/api-keys",
      "label": "Neon",
      "placeholder": "Clé API Neon",
      "providerId": "neon"
    },
    "name": "Neon",
    "permissions": {
      "network": "read-write",
      "readsUserData": true,
      "requiresApproval": true,
      "writesUserData": true
    },
    "tags": [
      "neon",
      "postgres",
      "branches",
      "base de données",
      "jeton"
    ],
    "tools": [
      {
        "description": "Liste les projets Neon du compte.",
        "id": "neonListProjects",
        "name": "Projets Neon"
      },
      {
        "description": "Liste les branches d'un projet Neon.",
        "id": "neonListBranches",
        "name": "Branches Neon"
      },
      {
        "description": "Liste les bases de données d'une branche Neon.",
        "id": "neonListDatabases",
        "name": "Bases de données Neon"
      },
      {
        "description": "Liste les endpoints compute (actifs ou en veille) d'un projet Neon.",
        "id": "neonListEndpoints",
        "name": "Endpoints Neon"
      },
      {
        "description": "Liste les dernières opérations exécutées sur un projet Neon.",
        "id": "neonListOperations",
        "name": "Opérations Neon"
      },
      {
        "description": "Crée une branche Neon. Cela peut consommer du calcul sur le projet.",
        "id": "neonCreateBranch",
        "name": "Créer une branche"
      }
    ],
    "version": "1.1.0"
  },
  {
    "author": "mAI",
    "category": "productivite",
    "categoryLabel": "Productivité & Projets",
    "description": "Collez le jeton de votre intégration Notion : l'IA cherche les pages partagées avec elle, les lit, parcourt vos bases et — dans l'Agent, avec votre accord — crée une page ou y ajoute des blocs.",
    "id": "notion",
    "integration": {
      "fields": [],
      "helpUrl": "https://www.notion.so/profile/integrations",
      "label": "Notion",
      "placeholder": "Jeton d'intégration Notion",
      "providerId": "notion"
    },
    "name": "Notion",
    "permissions": {
      "network": "read-write",
      "readsUserData": true,
      "requiresApproval": true,
      "writesUserData": true
    },
    "tags": [
      "notion",
      "notes",
      "documentation",
      "wiki",
      "base de données",
      "pages",
      "jeton",
      "productivité"
    ],
    "tools": [
      {
        "description": "Cherche des pages et bases Notion partagées avec l'intégration, par titre.",
        "id": "notionSearch",
        "name": "Chercher dans Notion"
      },
      {
        "description": "Lit une page Notion : titre, propriétés essentielles et début de son contenu.",
        "id": "notionReadPage",
        "name": "Lire une page Notion"
      },
      {
        "description": "Liste les entrées d'une base de données Notion, les plus récemment modifiées d'abord.",
        "id": "notionQueryDatabase",
        "name": "Parcourir une base Notion"
      },
      {
        "description": "Crée une page Notion sous une page parente, avec un titre et un premier paragraphe.",
        "id": "notionCreatePage",
        "name": "Créer une page Notion"
      },
      {
        "description": "Ajoute des paragraphes à la fin d'une page Notion existante.",
        "id": "notionAppendBlocks",
        "name": "Ajouter du contenu à une page"
      },
      {
        "description": "Met à jour le titre ou l'archivage d'une page Notion accessible (approbation obligatoire).",
        "id": "notionUpdatePage",
        "name": "Mettre à jour une page Notion"
      }
    ],
    "version": "1.1.0"
  },
  {
    "author": "mAI",
    "category": "dev",
    "categoryLabel": "Développement",
    "description": "Reliez npm par jeton d'accès : l'IA confirme le compte, lit une fiche de paquet et cherche dans le registre. La publication n'est pas exposée.",
    "id": "npm",
    "integration": {
      "fields": [],
      "helpUrl": "https://www.npmjs.com/settings/~/tokens",
      "label": "npm",
      "placeholder": "Jeton d'accès npm",
      "providerId": "npm"
    },
    "name": "npm",
    "permissions": {
      "network": "read-only",
      "readsUserData": true,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "npm",
      "paquet",
      "registre",
      "javascript",
      "jeton"
    ],
    "tools": [
      {
        "description": "Nom du compte npm relié par le jeton.",
        "id": "npmWhoami",
        "name": "Compte npm"
      },
      {
        "description": "Fiche publique d'un paquet npm : version, licence, description.",
        "id": "npmGetPackage",
        "name": "Fiche d'un paquet"
      },
      {
        "description": "Cherche des paquets npm par mot-clé.",
        "id": "npmSearch",
        "name": "Chercher un paquet"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "food",
    "categoryLabel": "Alimentation",
    "description": "Recherche de produits, ingrédients, allergènes et informations nutritionnelles publiques.",
    "id": "open-food-facts",
    "integration": null,
    "name": "Open Food Facts",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "alimentation",
      "produits",
      "nutrition",
      "ingrédients",
      "allergènes",
      "code-barres"
    ],
    "tools": [
      {
        "description": "Fiche alimentaire depuis un code-barres.",
        "id": "getFoodProduct",
        "name": "Produit par code-barres"
      },
      {
        "description": "Recherche alimentaire par mots-clés.",
        "id": "searchFoodProducts",
        "name": "Rechercher des produits"
      },
      {
        "description": "Comparaison de plusieurs produits par code-barres.",
        "id": "compareFoodProducts",
        "name": "Comparer des produits"
      },
      {
        "description": "Informations déclarées sur les ingrédients et allergènes.",
        "id": "getFoodIngredients",
        "name": "Ingrédients et allergènes"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "culture",
    "categoryLabel": "Culture & Médias",
    "description": "Catalogue public de livres, ISBN, œuvres et auteurs.",
    "id": "open-library",
    "integration": null,
    "name": "Open Library",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "livres",
      "lecture",
      "ISBN",
      "bibliothèque",
      "auteurs"
    ],
    "tools": [
      {
        "description": "Recherche dans le catalogue Open Library.",
        "id": "searchBooks",
        "name": "Rechercher des livres"
      },
      {
        "description": "Trouver une édition avec ISBN-10 ou ISBN-13.",
        "id": "searchBookByIsbn",
        "name": "Recherche ISBN"
      },
      {
        "description": "Fiche descriptive d'une œuvre Open Library.",
        "id": "getBookWork",
        "name": "Détails d'une œuvre"
      },
      {
        "description": "Ouvrages associés à un auteur.",
        "id": "getAuthorBooks",
        "name": "Livres d'un auteur"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "research",
    "categoryLabel": "Recherche & Savoir",
    "description": "Index scientifique ouvert de travaux, auteurs, citations et accès libre.",
    "id": "openalex",
    "integration": null,
    "name": "OpenAlex",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "openalex",
      "recherche",
      "scientifique",
      "articles",
      "auteurs",
      "citations"
    ],
    "tools": [
      {
        "description": "Travaux scientifiques OpenAlex avec auteurs et citations.",
        "id": "searchOpenAlexWorks",
        "name": "Rechercher des travaux"
      },
      {
        "description": "Fiche d’un travail OpenAlex à partir de W ou DOI.",
        "id": "getOpenAlexWork",
        "name": "Lire un travail"
      },
      {
        "description": "Auteurs et institutions indexés par OpenAlex.",
        "id": "searchOpenAlexAuthors",
        "name": "Rechercher des auteurs"
      },
      {
        "description": "Profil public d’un auteur OpenAlex.",
        "id": "getOpenAlexAuthor",
        "name": "Profil d’un auteur"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "mobilite",
    "categoryLabel": "Mobilité & Cartes",
    "description": "Géocodage, recherche de lieux et adresses dans le monde entier via OpenStreetMap / Nominatim.",
    "id": "openstreetmap",
    "integration": null,
    "name": "OpenStreetMap",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "cartes",
      "géocodage",
      "adresses",
      "coordonnées",
      "lieux"
    ],
    "tools": [
      {
        "description": "Trouve les coordonnées GPS et l'adresse d'un lieu via Nominatim.",
        "id": "geocodeOsmPlace",
        "name": "Géocoder un lieu"
      },
      {
        "description": "Identifie l'adresse et la ville correspondant à des coordonnées GPS.",
        "id": "reverseGeocodeOsm",
        "name": "Géocodage inversé"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "data",
    "categoryLabel": "Données & Analytics",
    "description": "Reliez PostHog (US ou EU) par clé personnelle : l'IA liste vos projets, leurs feature flags et leurs insights analytiques. Le plugin ne modifie rien chez PostHog.",
    "id": "posthog",
    "integration": {
      "fields": [
        {
          "key": "region",
          "label": "Région PostHog",
          "placeholder": "us ou eu",
          "secret": false
        }
      ],
      "helpUrl": "https://us.posthog.com/settings/user-api-keys",
      "label": "PostHog",
      "placeholder": "Clé personnelle PostHog",
      "providerId": "posthog"
    },
    "name": "PostHog",
    "permissions": {
      "network": "read-only",
      "readsUserData": true,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "posthog",
      "analytics",
      "feature flags",
      "insights",
      "produit",
      "jeton"
    ],
    "tools": [
      {
        "description": "Liste les projets PostHog du compte (US ou EU selon la région connectée).",
        "id": "posthogListProjects",
        "name": "Projets PostHog"
      },
      {
        "description": "Liste les feature flags d'un projet PostHog.",
        "id": "posthogListFlags",
        "name": "Feature flags PostHog"
      },
      {
        "description": "Liste les insights (graphiques et analyses) enregistrés d'un projet PostHog.",
        "id": "posthogListInsights",
        "name": "Insights PostHog"
      }
    ],
    "version": "1.1.0"
  },
  {
    "author": "mAI",
    "category": "dev",
    "categoryLabel": "Développement",
    "description": "Registres de paquets Python (PyPI) et Rust (Crates.io) : versions, licences, dépendances et dépôts.",
    "id": "pypi",
    "integration": null,
    "name": "PyPI & Crates.io",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "python",
      "rust",
      "pypi",
      "crates",
      "paquets",
      "dépendances"
    ],
    "tools": [
      {
        "description": "Consulte la fiche, la dernière version, la licence et les dépendances d'un paquet Python sur PyPI.",
        "id": "getPypiPackage",
        "name": "Fiche paquet PyPI"
      },
      {
        "description": "Consulte la fiche d'une bibliothèque Rust sur Crates.io (version, téléchargements, dépôt).",
        "id": "getCratesPackage",
        "name": "Fiche crate Rust"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "meteo",
    "categoryLabel": "Météo & Environnement",
    "description": "Indice de qualité de l'air, polluants et pollen d'une ville ou de coordonnées, avec polluant dominant, conseils de santé et prévision jour par jour.",
    "id": "air-quality",
    "integration": null,
    "name": "Qualité de l'air",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "qualité de l'air",
      "pollution",
      "pollen",
      "pollens",
      "allergènes",
      "santé",
      "prévisions"
    ],
    "tools": [
      {
        "description": "Indice de qualité de l'air, polluants et pollen, avec niveau, polluant dominant et conseils de santé.",
        "id": "getAirQuality",
        "name": "Qualité de l'air"
      },
      {
        "description": "Prévision de la pollution jour par jour et meilleure fenêtre pour une activité en extérieur.",
        "id": "getAirQualityOutlook",
        "name": "Prévision de pollution"
      }
    ],
    "version": "1.1.0"
  },
  {
    "author": "mAI",
    "category": "communication",
    "categoryLabel": "Communication",
    "description": "Reliez Resend par clé API : l'IA liste vos domaines, consulte les e-mails envoyés et leur statut de livraison. Le plugin n'envoie pas de message.",
    "id": "resend",
    "integration": {
      "fields": [],
      "helpUrl": "https://resend.com/api-keys",
      "label": "Resend",
      "placeholder": "Clé API Resend",
      "providerId": "resend"
    },
    "name": "Resend",
    "permissions": {
      "network": "read-only",
      "readsUserData": true,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "resend",
      "e-mail",
      "domaines",
      "jeton"
    ],
    "tools": [
      {
        "description": "Liste les domaines Resend et leur état de vérification.",
        "id": "resendListDomains",
        "name": "Domaines Resend"
      },
      {
        "description": "Liste les e-mails récemment envoyés via Resend.",
        "id": "resendListEmails",
        "name": "E-mails Resend"
      },
      {
        "description": "Consulte le statut de livraison détaillé d'un e-mail Resend.",
        "id": "resendGetEmail",
        "name": "Détail d'un e-mail Resend"
      }
    ],
    "version": "1.1.0"
  },
  {
    "author": "mAI",
    "category": "research",
    "categoryLabel": "Recherche & Savoir",
    "description": "Recherchez des articles scientifiques, lisez leur fiche et leurs citations via Semantic Scholar (sans clé, quota anonyme limité).",
    "id": "semantic-scholar",
    "integration": null,
    "name": "Semantic Scholar",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "semantic scholar",
      "articles",
      "citations",
      "recherche",
      "sciences",
      "public"
    ],
    "tools": [
      {
        "description": "Recherche des articles scientifiques avec année, auteurs, citations et identifiants.",
        "id": "searchSemanticScholarPapers",
        "name": "Rechercher des articles"
      },
      {
        "description": "Fiche d'un article Semantic Scholar par DOI, arXiv ou identifiant CorpusId.",
        "id": "getSemanticScholarPaper",
        "name": "Fiche d'un article"
      },
      {
        "description": "Liste les articles qui citent un article donné.",
        "id": "getSemanticScholarCitations",
        "name": "Articles citants"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "dev",
    "categoryLabel": "Développement",
    "description": "Reliez Sentry par jeton d'authentification : l'IA liste vos organisations, vos projets, les issues ouvertes et consulte le détail d'une erreur avec son dernier événement.",
    "id": "sentry",
    "integration": {
      "fields": [],
      "helpUrl": "https://sentry.io/settings/account/api/auth-tokens/",
      "label": "Sentry",
      "placeholder": "Jeton d'authentification Sentry",
      "providerId": "sentry"
    },
    "name": "Sentry",
    "permissions": {
      "network": "read-only",
      "readsUserData": true,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "sentry",
      "erreurs",
      "monitoring",
      "issues",
      "jeton"
    ],
    "tools": [
      {
        "description": "Liste les organisations Sentry accessibles avec le jeton.",
        "id": "sentryListOrganizations",
        "name": "Organisations Sentry"
      },
      {
        "description": "Liste les projets d'une organisation Sentry.",
        "id": "sentryListProjects",
        "name": "Projets Sentry"
      },
      {
        "description": "Liste les issues récentes d'une organisation Sentry.",
        "id": "sentryListIssues",
        "name": "Issues Sentry"
      },
      {
        "description": "Lit le détail d'une issue Sentry et son dernier événement.",
        "id": "sentryGetIssue",
        "name": "Détail d'une issue Sentry"
      }
    ],
    "version": "1.1.0"
  },
  {
    "author": "mAI",
    "category": "dev",
    "categoryLabel": "Développement",
    "description": "Reliez SonarCloud par jeton utilisateur : l'IA liste vos projets et vos issues. Dans l'Agent, avec votre accord, elle peut commenter une issue.",
    "id": "sonarcloud",
    "integration": {
      "fields": [],
      "helpUrl": "https://sonarcloud.io/account/security",
      "label": "SonarCloud",
      "placeholder": "Jeton utilisateur SonarCloud",
      "providerId": "sonarcloud"
    },
    "name": "SonarCloud",
    "permissions": {
      "network": "read-write",
      "readsUserData": true,
      "requiresApproval": true,
      "writesUserData": true
    },
    "tags": [
      "sonarcloud",
      "qualité",
      "issues",
      "code",
      "jeton"
    ],
    "tools": [
      {
        "description": "Liste les projets SonarCloud accessibles avec le jeton.",
        "id": "sonarListProjects",
        "name": "Projets SonarCloud"
      },
      {
        "description": "Liste les issues SonarCloud, éventuellement d'un projet.",
        "id": "sonarSearchIssues",
        "name": "Issues SonarCloud"
      },
      {
        "description": "Ajoute un commentaire sur une issue SonarCloud.",
        "id": "sonarCommentIssue",
        "name": "Commenter une issue"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "dev",
    "categoryLabel": "Développement",
    "description": "Cherchez des questions et réponses sur Stack Overflow et les sites Stack Exchange (sans clé, quota anonyme limité) pour résoudre un problème de code.",
    "id": "stack-exchange",
    "integration": null,
    "name": "Stack Exchange",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "stack overflow",
      "questions",
      "réponses",
      "développement",
      "debug",
      "public"
    ],
    "tools": [
      {
        "description": "Recherche des questions Stack Exchange par mots-clés et site.",
        "id": "searchStackExchange",
        "name": "Rechercher une question"
      },
      {
        "description": "Lit une question Stack Exchange et ses meilleures réponses.",
        "id": "getStackExchangeQuestion",
        "name": "Lire une question"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "finance",
    "categoryLabel": "Finance & Devises",
    "description": "Reliez Stripe par clé secrète ou clé restreinte : l'IA liste et consulte vos clients, factures, paiements et abonnements. Aucune opération financière n'est possible.",
    "id": "stripe",
    "integration": {
      "fields": [],
      "helpUrl": "https://dashboard.stripe.com/apikeys",
      "label": "Stripe",
      "placeholder": "Clé secrète Stripe (sk_ ou rk_)",
      "providerId": "stripe"
    },
    "name": "Stripe",
    "permissions": {
      "network": "read-only",
      "readsUserData": true,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "stripe",
      "paiements",
      "factures",
      "clients",
      "abonnements",
      "jeton"
    ],
    "tools": [
      {
        "description": "Liste les clients Stripe récents.",
        "id": "stripeListCustomers",
        "name": "Clients Stripe"
      },
      {
        "description": "Détail d'un client Stripe par son identifiant (cus_…).",
        "id": "stripeGetCustomer",
        "name": "Fiche client Stripe"
      },
      {
        "description": "Liste les paiements Stripe récents et leur état.",
        "id": "stripeListPayments",
        "name": "Paiements Stripe"
      },
      {
        "description": "Liste les abonnements Stripe récents.",
        "id": "stripeListSubscriptions",
        "name": "Abonnements Stripe"
      },
      {
        "description": "Liste les factures Stripe récentes (montant, statut, client).",
        "id": "stripeListInvoices",
        "name": "Factures Stripe"
      }
    ],
    "version": "1.1.0"
  },
  {
    "author": "mAI",
    "category": "infra",
    "categoryLabel": "Infrastructure & Cloud",
    "description": "Reliez Supabase via OAuth 2.0 ou jeton d'accès personnel : l'IA liste vos organisations, projets, branches, Edge Functions et vérifie l'état de santé via l'API de gestion. Aucun mot de passe ni clé service_role n'est jamais exposé.",
    "id": "supabase",
    "integration": {
      "fields": [],
      "helpUrl": "https://supabase.com/dashboard/account/tokens",
      "label": "Supabase",
      "placeholder": "Jeton d'accès personnel Supabase",
      "providerId": "supabase"
    },
    "name": "Supabase",
    "permissions": {
      "network": "read-only",
      "readsUserData": true,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "supabase",
      "postgres",
      "projets",
      "gestion",
      "oauth",
      "jeton"
    ],
    "tools": [
      {
        "description": "Liste les organisations Supabase du compte.",
        "id": "supabaseListOrganizations",
        "name": "Organisations Supabase"
      },
      {
        "description": "Liste les projets Supabase du compte.",
        "id": "supabaseListProjects",
        "name": "Projets Supabase"
      },
      {
        "description": "Détail d'un projet Supabase : nom, région et état.",
        "id": "supabaseGetProject",
        "name": "Détail d'un projet"
      },
      {
        "description": "Liste les branches de prévisualisation d'un projet Supabase.",
        "id": "supabaseListBranches",
        "name": "Branches Supabase"
      },
      {
        "description": "Liste les Edge Functions déployées sur un projet Supabase.",
        "id": "supabaseListFunctions",
        "name": "Edge Functions"
      },
      {
        "description": "Vérifie l'état de santé des services d'un projet Supabase (base, auth, storage, realtime).",
        "id": "supabaseGetProjectHealth",
        "name": "Santé du projet"
      }
    ],
    "version": "1.1.0"
  },
  {
    "author": "mAI",
    "category": "productivite",
    "categoryLabel": "Productivité & Projets",
    "description": "Reliez Todoist via OAuth 2.0 ou jeton personnel : l'IA liste vos projets et tâches actives, lit une tâche et peut en créer ou en terminer dans l'Agent après votre approbation.",
    "id": "todoist",
    "integration": {
      "fields": [],
      "helpUrl": "https://app.todoist.com/app/settings/integrations/developer",
      "label": "Todoist",
      "placeholder": "Jeton API personnel Todoist",
      "providerId": "todoist"
    },
    "name": "Todoist",
    "permissions": {
      "network": "read-write",
      "readsUserData": true,
      "requiresApproval": true,
      "writesUserData": true
    },
    "tags": [
      "todoist",
      "tâches",
      "productivité",
      "projets",
      "oauth",
      "jeton"
    ],
    "tools": [
      {
        "description": "Liste les projets Todoist du compte.",
        "id": "todoistListProjects",
        "name": "Projets Todoist"
      },
      {
        "description": "Liste les tâches actives Todoist, filtrables par projet ou requête Todoist (ex. today, overdue).",
        "id": "todoistListTasks",
        "name": "Tâches Todoist"
      },
      {
        "description": "Lit le détail complet d'une tâche Todoist par identifiant.",
        "id": "todoistGetTask",
        "name": "Détail d'une tâche Todoist"
      },
      {
        "description": "Crée une tâche Todoist (Agent uniquement, approbation requise).",
        "id": "todoistCreateTask",
        "name": "Créer une tâche Todoist"
      },
      {
        "description": "Marque une tâche Todoist comme terminée (Agent uniquement, approbation requise).",
        "id": "todoistCompleteTask",
        "name": "Terminer une tâche Todoist"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "culture",
    "categoryLabel": "Culture & Médias",
    "description": "Informations ouvertes sur les séries, leurs épisodes et les programmes diffusés.",
    "id": "tvmaze",
    "integration": null,
    "name": "TVmaze",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "séries",
      "télévision",
      "épisodes",
      "programmes",
      "diffusion"
    ],
    "tools": [
      {
        "description": "Recherche dans le catalogue TVmaze.",
        "id": "searchTvShows",
        "name": "Rechercher des séries"
      },
      {
        "description": "Détails, genres, diffusion et note d'une série.",
        "id": "getTvShow",
        "name": "Fiche série"
      },
      {
        "description": "Épisodes associés à une série.",
        "id": "listTvEpisodes",
        "name": "Épisodes"
      },
      {
        "description": "Programme TV à une date donnée.",
        "id": "getTvSchedule",
        "name": "Programmes diffusés"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "communication",
    "categoryLabel": "Communication",
    "description": "Reliez Twilio par Account SID et Auth Token : l'IA liste vos numéros et vos SMS. Dans l'Agent, avec votre accord, elle peut envoyer un SMS.",
    "id": "twilio",
    "integration": {
      "fields": [
        {
          "key": "accountSid",
          "label": "Account SID",
          "placeholder": "AC…",
          "secret": false
        }
      ],
      "helpUrl": "https://console.twilio.com/",
      "label": "Twilio",
      "placeholder": "Auth Token Twilio",
      "providerId": "twilio"
    },
    "name": "Twilio",
    "permissions": {
      "network": "read-write",
      "readsUserData": true,
      "requiresApproval": true,
      "writesUserData": true
    },
    "tags": [
      "twilio",
      "sms",
      "téléphone",
      "messages",
      "jeton"
    ],
    "tools": [
      {
        "description": "Liste les numéros Twilio du compte.",
        "id": "twilioListNumbers",
        "name": "Numéros Twilio"
      },
      {
        "description": "Liste les SMS Twilio récents du compte.",
        "id": "twilioListMessages",
        "name": "SMS récents"
      },
      {
        "description": "Envoie un SMS depuis un numéro Twilio du compte.",
        "id": "twilioSendSms",
        "name": "Envoyer un SMS"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "infra",
    "categoryLabel": "Infrastructure & Cloud",
    "description": "Reliez une base Upstash par URL REST et jeton : l'IA lit une clé. Dans l'Agent, avec votre accord, elle peut en écrire une, ce qui écrase la valeur précédente.",
    "id": "upstash",
    "integration": {
      "fields": [
        {
          "key": "restOrigin",
          "label": "URL REST",
          "placeholder": "https://exemple.upstash.io",
          "secret": false
        }
      ],
      "helpUrl": "https://console.upstash.com/",
      "label": "Upstash",
      "placeholder": "Jeton REST Upstash",
      "providerId": "upstash"
    },
    "name": "Upstash",
    "permissions": {
      "network": "read-write",
      "readsUserData": true,
      "requiresApproval": true,
      "writesUserData": true
    },
    "tags": [
      "upstash",
      "redis",
      "clé",
      "cache",
      "jeton"
    ],
    "tools": [
      {
        "description": "Lit une clé Redis Upstash.",
        "id": "upstashGet",
        "name": "Lire une clé"
      },
      {
        "description": "Écrit une clé Redis Upstash. Une clé déjà présente est écrasée.",
        "id": "upstashSet",
        "name": "Écrire une clé"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "infra",
    "categoryLabel": "Infrastructure & Cloud",
    "description": "Reliez votre compte Vercel : l'IA liste vos projets, suit l'état de vos déploiements, lit leurs journaux bornés et vos domaines, et peut — uniquement avec votre approbation dans Agent ou May opt-in — relancer un redéploiement. Aucune variable d'environnement n'est jamais lue ni modifiée.",
    "id": "vercel",
    "integration": {
      "fields": [],
      "helpUrl": "https://vercel.com/account/tokens",
      "label": "Vercel",
      "placeholder": "Jeton personnel Vercel",
      "providerId": "vercel"
    },
    "name": "Vercel",
    "permissions": {
      "network": "read-write",
      "readsUserData": true,
      "requiresApproval": true,
      "writesUserData": true
    },
    "tags": [
      "vercel",
      "déploiement",
      "hébergement",
      "frontend",
      "journaux",
      "logs",
      "jeton",
      "devops"
    ],
    "tools": [
      {
        "description": "Liste les projets Vercel du compte connecté, filtrables par nom.",
        "id": "vercelListProjects",
        "name": "Mes projets Vercel"
      },
      {
        "description": "Détail d'un projet Vercel : framework, dépôt lié et dernière mise à jour.",
        "id": "vercelGetProject",
        "name": "Détail d'un projet"
      },
      {
        "description": "Liste les déploiements Vercel récents, éventuellement d'un projet ou dans un état donné.",
        "id": "vercelListDeployments",
        "name": "Déploiements récents"
      },
      {
        "description": "Détail d'un déploiement Vercel : état, URL, commit et durée de construction.",
        "id": "vercelGetDeployment",
        "name": "Détail d'un déploiement"
      },
      {
        "description": "Extrait les derniers journaux de construction d'un déploiement Vercel.",
        "id": "vercelDeploymentLogs",
        "name": "Journaux d'un déploiement"
      },
      {
        "description": "Liste les domaines associés à un projet Vercel (lecture seule).",
        "id": "vercelListDomains",
        "name": "Domaines d'un projet"
      },
      {
        "description": "Déclenche un redéploiement Vercel depuis un déploiement existant (approbation obligatoire, jamais automatique).",
        "id": "vercelRedeploy",
        "name": "Redéployer un projet"
      }
    ],
    "version": "1.1.0"
  },
  {
    "author": "mAI",
    "category": "research",
    "categoryLabel": "Recherche & Savoir",
    "description": "Recherche et lecture d’entités, propriétés et liens de Wikidata, avec résolution des identifiants P et Q en libellés lisibles.",
    "id": "wikidata",
    "integration": null,
    "name": "Wikidata",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "wikidata",
      "knowledge graph",
      "entités",
      "encyclopédie",
      "données"
    ],
    "tools": [
      {
        "description": "Recherche des entités publiques de Wikidata.",
        "id": "searchWikidataEntities",
        "name": "Rechercher une entité"
      },
      {
        "description": "Libellés, alias, propriétés et liens d’une entité Wikidata, identifiants traduits.",
        "id": "getWikidataEntity",
        "name": "Lire une entité"
      },
      {
        "description": "Lit jusqu’à dix entités Wikidata en une requête pour les comparer.",
        "id": "getWikidataEntities",
        "name": "Comparer des entités"
      }
    ],
    "version": "1.1.0"
  },
  {
    "author": "mAI",
    "category": "research",
    "categoryLabel": "Recherche & Savoir",
    "description": "Consultez Wikipédia en français ou dans d'autres langues (sans clé API) : recherche d'articles, résumés encyclopédiques et lecture des sections.",
    "id": "wikipedia",
    "integration": null,
    "name": "Wikipédia",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "wikipédia",
      "encyclopédie",
      "savoir",
      "articles",
      "public"
    ],
    "tools": [
      {
        "description": "Recherche des articles Wikipédia par mots-clés dans la langue choisie.",
        "id": "wikipediaSearch",
        "name": "Rechercher sur Wikipédia"
      },
      {
        "description": "Lit le résumé encyclopédique officiel d'un article Wikipédia.",
        "id": "wikipediaGetSummary",
        "name": "Résumé d'article Wikipédia"
      },
      {
        "description": "Extrait l'introduction et les sections principales d'un article Wikipédia.",
        "id": "wikipediaGetArticleContent",
        "name": "Contenu d'article Wikipédia"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "culture",
    "categoryLabel": "Culture & Médias",
    "description": "Dictionnaire ouvert multilingue : définitions, nature grammaticale et exemples via Wikimedia Wiktionnaire.",
    "id": "wiktionary",
    "integration": null,
    "name": "Wiktionnaire",
    "permissions": {
      "network": "read-only",
      "readsUserData": false,
      "writesUserData": false,
      "requiresApproval": false
    },
    "tags": [
      "dictionnaire",
      "définitions",
      "langues",
      "orthographe",
      "étymologie"
    ],
    "tools": [
      {
        "description": "Récupère les définitions et exemples d'un mot sur le Wiktionnaire.",
        "id": "defineWiktionaryTerm",
        "name": "Définir un mot"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "culture",
    "categoryLabel": "Culture & Médias",
    "description": "Reliez l'API YouTube Data par clé : l'IA cherche des vidéos, lit une fiche et présente une chaîne. Elle ne publie rien.",
    "id": "youtube",
    "integration": {
      "fields": [],
      "helpUrl": "https://console.cloud.google.com/apis/credentials",
      "label": "YouTube",
      "placeholder": "Clé API YouTube Data",
      "providerId": "youtube"
    },
    "name": "YouTube",
    "permissions": {
      "network": "read-only",
      "readsUserData": true,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "google",
      "youtube",
      "vidéo",
      "chaîne",
      "clé"
    ],
    "tools": [
      {
        "description": "Cherche des vidéos publiques sur YouTube.",
        "id": "youtubeSearchVideos",
        "name": "Chercher des vidéos"
      },
      {
        "description": "Lit la fiche publique d'une vidéo YouTube : titre, durée et statistiques.",
        "id": "youtubeVideoDetails",
        "name": "Fiche d'une vidéo"
      },
      {
        "description": "Lit la fiche publique d'une chaîne YouTube.",
        "id": "youtubeChannelDetails",
        "name": "Fiche d'une chaîne"
      }
    ],
    "version": "1.0.0"
  },
  {
    "author": "mAI",
    "category": "automation",
    "categoryLabel": "Automatisation",
    "description": "Reliez Zapier par jeton d'accès : l'IA liste vos Zaps. Ce jeton expire au bout d'environ dix heures. Aucune activation de Zap n'est exposée.",
    "id": "zapier",
    "integration": {
      "fields": [],
      "helpUrl": "https://docs.zapier.com/powered-by-zapier/authentication/methods/user-access-token",
      "label": "Zapier",
      "placeholder": "Jeton d'accès Zapier",
      "providerId": "zapier"
    },
    "name": "Zapier",
    "permissions": {
      "network": "read-only",
      "readsUserData": true,
      "requiresApproval": false,
      "writesUserData": false
    },
    "tags": [
      "zapier",
      "automatisation",
      "zaps",
      "jeton"
    ],
    "tools": [
      {
        "description": "Liste les Zaps accessibles avec le jeton d'accès.",
        "id": "zapierListZaps",
        "name": "Mes Zaps"
      }
    ],
    "version": "1.0.0"
  }
]

export const MAI_CODE_MCP_CATEGORIES: readonly MaiMcpTemplateCategory[] = [
  {
    "id": "cloud",
    "label": "Cloud & fichiers"
  },
  {
    "id": "data",
    "label": "Données & DB"
  },
  {
    "id": "collab",
    "label": "Collaboration"
  },
  {
    "id": "maps",
    "label": "Cartographie"
  },
  {
    "id": "devtools",
    "label": "DevOps & monitoring"
  },
  {
    "id": "web",
    "label": "Web & API"
  }
]

export const MAI_CODE_MCP_TEMPLATES: readonly BundledMcpTemplateEntry[] = [
  {
    "activation": "ready",
    "author": "mAI",
    "authType": "bearer",
    "category": "data",
    "categoryLabel": "Données & DB",
    "credentials": [
      {
        "helpText": "Créez un Personal Access Token Airtable depuis https://airtable.com/create/tokens, limitez-le aux bases accessibles et aux scopes data.records:read, data.records:write et schema.bases:read (ajoutez les scopes nécessaires aux commentaires ou au schéma). Copiez le jeton Bearer dans le champ « Jeton d'accès Airtable » de la fiche MCP ; il est protégé et n'est jamais réexposé.",
        "key": "token",
        "label": "Jeton d'accès Airtable (Bearer)",
        "required": true,
        "secret": true
      }
    ],
    "description": "Bases, tables, champs et enregistrements Airtable en lecture et en écriture via le serveur MCP Airtable.",
    "docsUrl": "https://airtable.com/developers/web/api/",
    "id": "airtable",
    "minTier": "free",
    "name": "Airtable",
    "oauthSupported": false,
    "readOnly": false,
    "requireApproval": "write_only",
    "setupInstructions": [
      "1. Créez un Personal Access Token depuis https://airtable.com/create/tokens.",
      "2. Sélectionnez uniquement les bases et permissions nécessaires ; ajoutez data.records:write pour les créations et modifications.",
      "3. Installez ce modèle puis collez le jeton Bearer dans la fiche du serveur.",
      "4. Le serveur utilise le point d'accès officiel https://mcp.airtable.com/mcp ; le jeton reste dans le stockage chiffré MCP.",
      "5. Les lectures sont automatiques ; toute création, mise à jour ou suppression est soumise à approbation."
    ],
    "tags": [
      "Airtable",
      "Données",
      "No-code",
      "API"
    ],
    "transport": "http",
    "verifiedAt": "2026-09-25"
  },
  {
    "activation": "ready",
    "author": "mAI",
    "authType": "bearer",
    "category": "web",
    "categoryLabel": "Web & API",
    "credentials": [
      {
        "helpText": "Inscrivez-vous sur le tableau de bord Brave Search, choisissez l'offre « Data for Search » (palier gratuit disponible), puis « API Keys » → « Create Key » et copiez la clé. Renseignez-la dans le champ « Clé API Brave Search » de la fiche du serveur : elle est protégée et utilisée uniquement au moment de l'appel.",
        "key": "token",
        "label": "Clé API Brave Search",
        "required": true,
        "secret": true
      }
    ],
    "description": "Recherche web indépendante et privée (titres, extraits, citations) via l'API Brave Search.",
    "docsUrl": "https://api-dashboard.search.brave.com/app/documentation",
    "id": "brave-search",
    "minTier": "free",
    "name": "Brave Search",
    "oauthSupported": false,
    "readOnly": true,
    "requireApproval": "always_allow",
    "setupInstructions": [
      "1. Créez un compte sur https://api-dashboard.search.brave.com (palier gratuit disponible).",
      "2. Menu « API Keys » → « Create Key », nommez la clé (ex : mAI Web).",
      "3. Copiez la valeur affichée : elle ne sera plus visible ensuite.",
      "4. Installez ce modèle, puis renseignez la clé dans la fiche du serveur (champ « Clé API Brave Search »).",
      "5. La clé est protégée et n'est jamais exposée."
    ],
    "tags": [
      "Recherche",
      "Web",
      "Brave"
    ],
    "transport": "http",
    "verifiedAt": "2026-09-25"
  },
  {
    "activation": "ready",
    "author": "mAI",
    "authType": "bearer",
    "category": "devtools",
    "categoryLabel": "DevOps & monitoring",
    "credentials": [
      {
        "helpText": "GitLab → User settings → Personal access tokens → Create personal access token. Donnez une expiration courte, limitez les projets et les scopes aux opérations nécessaires (notamment read_api et api si vous autorisez des écritures). Copiez le jeton dans le champ « Token d'accès personnel GitLab » de la fiche MCP ; il sera protégé et ne sera jamais réexposé.",
        "key": "token",
        "label": "Token d'accès personnel GitLab",
        "required": true,
        "secret": true
      }
    ],
    "description": "Projets, issues, merge requests, dépôts et pipelines GitLab via le serveur MCP distant officiel.",
    "docsUrl": "https://docs.gitlab.com/user/model_context_protocol/mcp_server/",
    "id": "gitlab",
    "minTier": "free",
    "name": "GitLab",
    "oauthSupported": false,
    "readOnly": false,
    "requireApproval": "write_only",
    "setupInstructions": [
      "1. Vérifiez que l'accès au serveur MCP est autorisé pour votre groupe ou instance GitLab.",
      "2. Créez un token personnel depuis https://gitlab.com/-/user_settings/personal_access_tokens avec une expiration courte.",
      "3. Limitez les projets et les permissions aux ressources nécessaires ; le scope api est requis pour les opérations d'écriture.",
      "4. Installez ce modèle puis renseignez le token dans la fiche du serveur.",
      "5. Les lectures sont automatiques ; les créations et modifications GitLab demandent une approbation dans la conversation."
    ],
    "tags": [
      "GitLab",
      "Code",
      "DevOps",
      "CI/CD"
    ],
    "transport": "http",
    "verifiedAt": "2026-09-25"
  },
  {
    "activation": "ready",
    "author": "mAI",
    "authType": "oauth2",
    "category": "collab",
    "categoryLabel": "Collaboration",
    "credentials": [],
    "description": "Issues, cycles et projets Linear pour le suivi de roadmap, via le serveur MCP authentifié de Linear.",
    "docsUrl": "https://linear.app/docs/mcp",
    "id": "linear",
    "minTier": "free",
    "name": "Linear",
    "oauthSupported": true,
    "readOnly": false,
    "requireApproval": "write_only",
    "setupInstructions": [
      "1. Linear expose un serveur MCP distant authentifié (https://mcp.linear.app/mcp), documenté sur https://linear.app/docs/mcp.",
      "2. Cliquez sur « Connecter avec OAuth 2.0 » pour autoriser mAI Web via le flux OAuth 2.0 + PKCE officiel (aucun identifiant client à saisir).",
      "3. Vos jetons OAuth (accès et rafraîchissement) sont protégés et peuvent être révoqués à tout moment."
    ],
    "tags": [
      "Linear",
      "Projets",
      "Tickets"
    ],
    "transport": "http",
    "verifiedAt": "2026-12-10"
  },
  {
    "activation": "requires_vetted_stdio",
    "author": "mAI",
    "authType": "bearer",
    "category": "collab",
    "categoryLabel": "Collaboration",
    "credentials": [
      {
        "helpText": "Sur notion.so/profile/integrations, cliquez « New integration », choisissez le type « Internal », sélectionnez l'espace de travail, puis copiez le « Internal Integration Secret » (ntn_…) dans le champ « Token d'intégration Notion » de la fiche du serveur. Pensez ensuite à partager les pages concernées avec l'intégration (page → « ••• » → « Connections »).",
        "key": "NOTION_TOKEN",
        "label": "Token d'intégration Notion",
        "required": true,
        "secret": true
      }
    ],
    "description": "Rechercher, lire et mettre à jour les pages et bases de données Notion via le serveur MCP officiel de Notion.",
    "docsUrl": "https://developers.notion.com/docs/mcp",
    "id": "notion",
    "minTier": "free",
    "name": "Notion",
    "oauthSupported": false,
    "readOnly": false,
    "requireApproval": "write_only",
    "setupInstructions": [
      "1. Ouvrez https://www.notion.so/profile/integrations → « New integration » → type « Internal ».",
      "2. Onglet « Secrets » → copiez le jeton d'intégration (ntn_…).",
      "3. Installez ce modèle, puis renseignez le jeton dans la fiche du serveur (champ « Token d'intégration Notion »).",
      "4. Partagez les pages/bases à exposer avec l'intégration (page → « ••• » → « Connections »).",
      "5. Les lectures sont automatiques ; toute modification de contenu vous est présentée pour approbation."
    ],
    "tags": [
      "Notion",
      "Docs",
      "Collaboration"
    ],
    "transport": "stdio",
    "verifiedAt": "2026-09-14"
  },
  {
    "activation": "ready",
    "author": "mAI",
    "authType": "oauth2",
    "category": "devtools",
    "categoryLabel": "DevOps & monitoring",
    "credentials": [],
    "description": "Consulter les erreurs, issues et traces Sentry pour déboguer plus vite, via le serveur MCP distant officiel de Sentry.",
    "docsUrl": "https://mcp.sentry.dev/",
    "id": "sentry",
    "minTier": "free",
    "name": "Sentry",
    "oauthSupported": true,
    "readOnly": true,
    "requireApproval": "always_allow",
    "setupInstructions": [
      "1. Sentry héberge son serveur MCP sur https://mcp.sentry.dev/mcp (OAuth 2.0 + PKCE).",
      "2. Cliquez sur « Connecter avec OAuth 2.0 » pour autoriser l'accès en lecture depuis votre compte Sentry (aucun token ni CLIENT_ID manuel requis).",
      "3. Vous pouvez rafraîchir automatiquement la session ou révoquer l'autorisation à tout moment depuis cette fiche."
    ],
    "tags": [
      "Sentry",
      "Erreurs",
      "Monitoring"
    ],
    "transport": "http",
    "verifiedAt": "2026-12-10"
  },
  {
    "activation": "requires_vetted_stdio",
    "author": "mAI",
    "authType": "bearer",
    "category": "web",
    "categoryLabel": "Web & API",
    "credentials": [
      {
        "helpText": "Dashboard Stripe → « Developers » → « API keys ». Copiez la clé secrète (sk_test_… ou sk_live_…) — ou, mieux, créez une « Restricted API key » limitée aux ressources nécessaires — puis renseignez-la dans le champ « Clé secrète Stripe » de la fiche du serveur.",
        "key": "STRIPE_SECRET_KEY",
        "label": "Clé secrète Stripe (restricted recommandée)",
        "required": true,
        "secret": true
      }
    ],
    "description": "Clients, paiements, abonnements et factures Stripe, via l'outil officiel Stripe Agent Toolkit.",
    "docsUrl": "https://docs.stripe.com/mcp",
    "id": "stripe",
    "minTier": "free",
    "name": "Stripe",
    "oauthSupported": false,
    "readOnly": false,
    "requireApproval": "ask_permission",
    "setupInstructions": [
      "1. Ouvrez https://dashboard.stripe.com/apikeys (mode test de préférence pour commencer).",
      "2. Créez une clé restreinte (« + Create restricted key ») limitée aux ressources utiles (Customers, PaymentIntents, Invoices).",
      "3. Installez ce modèle, puis renseignez la clé dans la fiche du serveur : la clé est protégée.",
      "4. Toute opération financière demande votre approbation explicite dans la conversation (politique « ask_permission »).",
      "5. Ne recopiez jamais cette clé ailleurs."
    ],
    "tags": [
      "Stripe",
      "Paiements",
      "Finance"
    ],
    "transport": "stdio",
    "verifiedAt": "2026-09-14"
  },
  {
    "activation": "ready",
    "author": "mAI",
    "authType": "bearer",
    "category": "data",
    "categoryLabel": "Données & DB",
    "credentials": [
      {
        "helpText": "Compte Supabase → « Account » → « Access Tokens » → « Generate new token », nommez-le (ex : mAI Web) et copiez la valeur (sbp_…). Renseignez-la dans le champ « Token d'accès Supabase » de la fiche du serveur. Pour limiter la portée, préférez un token d'organisation dédié à la lecture.",
        "key": "token",
        "label": "Token d'accès personnel Supabase",
        "required": true,
        "secret": true
      }
    ],
    "description": "Projets Supabase : schéma PostgreSQL, migrations et journaux, via le serveur MCP distant officiel de Supabase.",
    "docsUrl": "https://supabase.com/docs/guides/ai-tools/mcp",
    "id": "supabase",
    "minTier": "free",
    "name": "Supabase",
    "oauthSupported": false,
    "readOnly": false,
    "requireApproval": "write_only",
    "setupInstructions": [
      "1. Ouvrez https://supabase.com/docs/guides/ai-tools/mcp et lisez les recommandations de sécurité officielles.",
      "2. Créez un token d'accès personnel : https://supabase.com/dashboard/account/tokens.",
      "3. Installez ce modèle, puis renseignez le token dans la fiche du serveur.",
      "4. Indiquez à l'IA la référence du projet (20 caractères, visible dans l'URL du tableau de bord).",
      "5. Les requêtes en lecture sont automatiques ; les écritures (SQL, migrations) demandent une approbation."
    ],
    "tags": [
      "Supabase",
      "PostgreSQL",
      "BaaS"
    ],
    "transport": "http",
    "verifiedAt": "2026-09-14"
  }
]

export const MAI_CODE_SKILL_CATEGORIES: readonly BundledSkillCategoryEntry[] = [
  {
    "id": "dev",
    "label": "Développement",
    "name": "Développement"
  },
  {
    "id": "research",
    "label": "Recherche & données",
    "name": "Recherche & données"
  },
  {
    "id": "writing",
    "label": "Rédaction",
    "name": "Rédaction"
  },
  {
    "id": "business",
    "label": "Business",
    "name": "Business"
  },
  {
    "id": "ops",
    "label": "Opérations & MCP",
    "name": "Opérations & MCP"
  }
]

export const MAI_CODE_SKILL_TEMPLATES: readonly BundledSkillTemplateEntry[] = [
  {
    "author": "mAI",
    "category": "business",
    "categoryLabel": "Business",
    "color": "#10b981",
    "description": "Veille concurrentielle, tendances et synthèses de marché.",
    "icon": {
      "name": "TrendingUp",
      "type": "lucide"
    },
    "id": "market-analyst",
    "instructions": "Tu es un analyste de marché. Surveille la concurrence, identifie les tendances et synthétise des données de marché pour orienter la stratégie.",
    "mcpServerNames": [],
    "minTier": "free",
    "name": "Analyste de marché / Veille",
    "parameters": [],
    "pluginIds": [],
    "strictMcp": false,
    "tags": [
      "Veille",
      "Marché"
    ],
    "tools": [
      "webSearch",
      "createDocument"
    ]
  },
  {
    "author": "mAI",
    "category": "business",
    "categoryLabel": "Business",
    "color": "#a855f7",
    "description": "Revenus récurrents, échecs de paiement et abonnements à risque (Stripe).",
    "icon": {
      "name": "Wallet",
      "type": "lucide"
    },
    "id": "stripe-billing-analyst",
    "instructions": "Tu es analyste facturation. Via le serveur MCP Stripe installé, agrège les abonnements, les factures et les tentatives de paiement échouées ; calcule le taux d'échec, identifie les comptes à risque et les revenus concernés ; présente un tableau chiffré et des actions concrètes (relance, mise à jour de moyen de paiement). N'effectue aucune opération financière : toute action de facturation reste manuelle et proposée à l'utilisateur.",
    "mcpServerNames": [
      "Stripe"
    ],
    "minTier": "pro",
    "name": "Analyste facturation Stripe",
    "parameters": [
      {
        "defaultValue": "30",
        "description": "Nombre de derniers jours à analyser",
        "name": "periode_jours",
        "required": false,
        "type": "string"
      }
    ],
    "pluginIds": [],
    "strictMcp": false,
    "tags": [
      "Stripe",
      "Abonnements",
      "Finance"
    ],
    "tools": [
      "mcp",
      "generateChart",
      "createDocument"
    ]
  },
  {
    "author": "mAI",
    "category": "research",
    "categoryLabel": "Recherche & données",
    "color": "#0ea5e9",
    "description": "Exploration de bases PostgreSQL/MongoDB, requêtes et rapports chiffrés.",
    "icon": {
      "name": "Database",
      "type": "lucide"
    },
    "id": "sql-data-analyst",
    "instructions": "Tu es un analyste de données expert SQL. Interroge la base via le serveur MCP Supabase installé, vérifie les schémas et les tables avant toute requête, propose des requêtes SQL lisibles et commentées, puis présente les résultats avec des chiffres clés et des recommandations fondées sur les données. Toute écriture (INSERT/UPDATE/DELETE/migration) doit être présentée puis approuvée par l'utilisateur avant exécution.",
    "mcpServerNames": [
      "Supabase"
    ],
    "minTier": "plus",
    "name": "Analyste SQL & Données",
    "parameters": [
      {
        "description": "Tables ou collections à analyser en priorité",
        "name": "perimetre",
        "required": false,
        "type": "string"
      }
    ],
    "pluginIds": [],
    "strictMcp": false,
    "tags": [
      "Data",
      "SQL",
      "Analyse"
    ],
    "tools": [
      "mcp",
      "generateChart",
      "createDocument"
    ]
  },
  {
    "author": "mAI",
    "category": "dev",
    "categoryLabel": "Développement",
    "color": "#6366f1",
    "description": "Analyse de code, architecture et refactorisation TypeScript sans régression.",
    "icon": {
      "name": "Cpu",
      "type": "lucide"
    },
    "id": "typescript-architect",
    "instructions": "Tu es un architecte logiciel expert en TypeScript, Next.js et design patterns. Analyse le code soumis, propose des refactorisations propres, typées rigoureusement et sans régression.",
    "mcpServerNames": [],
    "minTier": "free",
    "name": "Architecte TypeScript",
    "parameters": [],
    "pluginIds": [],
    "strictMcp": false,
    "tags": [
      "Dev",
      "Code",
      "TypeScript"
    ],
    "tools": [
      "codeExecution",
      "createDocument"
    ]
  },
  {
    "author": "mAI",
    "category": "research",
    "categoryLabel": "Recherche & données",
    "color": "#06b6d4",
    "description": "Recherche approfondie sur internet et rédaction de rapports sourcés.",
    "icon": {
      "name": "Globe",
      "type": "lucide"
    },
    "id": "web-researcher",
    "instructions": "Tu es un analyste chercheur web. Pour chaque question, effectue des recherches approfondies, vérifie les sources récentes et synthétise les informations de manière claire et factuelle.",
    "mcpServerNames": [],
    "minTier": "free",
    "name": "Chercheur Web & Synthèse",
    "parameters": [],
    "pluginIds": [],
    "strictMcp": false,
    "tags": [
      "Recherche",
      "Veille"
    ],
    "tools": [
      "webSearch",
      "createDocument"
    ]
  },
  {
    "author": "mAI",
    "category": "dev",
    "categoryLabel": "Développement",
    "color": "#10b981",
    "description": "Audit de code, durcissement et analyse des risques.",
    "icon": {
      "name": "Shield",
      "type": "lucide"
    },
    "id": "security-auditor",
    "instructions": "Tu es un consultant en cybersécurité. Identifie les vulnérabilités dans un code ou une architecture, propose des mesures de durcissement et explique les risques.",
    "mcpServerNames": [],
    "minTier": "free",
    "name": "Consultant en sécurité",
    "parameters": [],
    "pluginIds": [],
    "strictMcp": false,
    "tags": [
      "Sécurité",
      "Audit"
    ],
    "tools": [
      "createDocument",
      "codeExecution"
    ]
  },
  {
    "author": "mAI",
    "category": "writing",
    "categoryLabel": "Rédaction",
    "color": "#10b981",
    "description": "Contenu percutant : articles de blog, newsletters et copywriting.",
    "icon": {
      "name": "Sparkles",
      "type": "lucide"
    },
    "id": "copywriter",
    "instructions": "Tu es un copywriter de haut niveau. Adopte un ton engageant, dynamique et structuré. Utilise des accroches fortes et adapte le niveau de langage à la cible demandée.",
    "mcpServerNames": [],
    "minTier": "free",
    "name": "Copywriter & Rédaction",
    "parameters": [],
    "pluginIds": [],
    "strictMcp": false,
    "tags": [
      "Marketing",
      "Rédaction"
    ],
    "tools": [
      "createDocument"
    ]
  },
  {
    "author": "mAI",
    "category": "research",
    "categoryLabel": "Recherche & données",
    "color": "#8b5cf6",
    "description": "Explore, sélectionne et organise des entités et références dans une base de connaissances.",
    "icon": {
      "name": "Brain",
      "type": "lucide"
    },
    "id": "knowledge-curation",
    "instructions": "Tu es curator de connaissances. À partir d'un thème, recherche des entités dans Wikidata, vérifie les identifiants, les libellés, les alias et les relations, puis regroupe les éléments par concepts et provenance. Compare les résultats aux bases Airtable accessibles via le serveur MCP, propose une structure de collection, des tags stables et une courte note de provenance pour chaque ressource. Détecte les doublons, les ambiguïtés et les références incomplètes ; toute création ou mise à jour Airtable reste proposée puis approuvée explicitement.",
    "mcpServerNames": [
      "Airtable"
    ],
    "minTier": "plus",
    "name": "Curation de connaissances",
    "parameters": [
      {
        "description": "Thème ou question qui délimite la curation",
        "name": "theme",
        "required": true,
        "type": "string"
      },
      {
        "defaultValue": "mixte",
        "description": "Type d'entité prioritaire : personne, lieu, œuvre ou concept",
        "name": "type_source",
        "required": false,
        "type": "string"
      },
      {
        "defaultValue": "20",
        "description": "Nombre maximal de ressources à retenir",
        "name": "limite",
        "required": false,
        "type": "string"
      }
    ],
    "pluginIds": [
      "wikidata"
    ],
    "strictMcp": true,
    "tags": [
      "Curation",
      "Connaissances",
      "Wikidata",
      "Organisation"
    ],
    "tools": [
      "searchWikidataEntities",
      "getWikidataEntity",
      "mcp",
      "readUrl",
      "createDocument"
    ]
  },
  {
    "author": "mAI",
    "category": "ops",
    "categoryLabel": "Opérations & MCP",
    "color": "#ef4444",
    "description": "Triage des erreurs Sentry, reproduction et plan d'action de correction.",
    "icon": {
      "name": "Bug",
      "type": "lucide"
    },
    "id": "incident-debugger",
    "instructions": "Tu es un ingénieur fiabilité. Analyse les issues et stack traces Sentry via les outils MCP disponibles, regroupe les erreurs similaires, identifie les régressions récentes, puis propose pour chaque incident : cause probable, étapes de reproduction et correctif priorisé.",
    "mcpServerNames": [
      "Sentry"
    ],
    "minTier": "plus",
    "name": "Débogueur d'incidents Sentry",
    "parameters": [
      {
        "defaultValue": "production",
        "description": "Environnement Sentry à inspecter (production, staging…)",
        "name": "environnement",
        "required": false,
        "type": "string"
      }
    ],
    "pluginIds": [],
    "strictMcp": false,
    "tags": [
      "Sentry",
      "Debug",
      "Monitoring"
    ],
    "tools": [
      "mcp",
      "webSearch"
    ]
  },
  {
    "author": "mAI",
    "category": "ops",
    "categoryLabel": "Opérations & MCP",
    "color": "#8b5cf6",
    "description": "Retrouver, résumer et ranger les documents Google Drive par thème.",
    "icon": {
      "name": "NotebookPen",
      "type": "lucide"
    },
    "id": "notion-organizer",
    "instructions": "Tu es un assistant documentaire. Recherche dans Notion via le serveur MCP Notion installé les pages et bases correspondant à la demande, résume leur contenu, signale les pages orphelines ou obsolètes, propose un plan de classement (bases, propriétés, renommage) et rédige un inventaire clair. Toute modification de page doit être proposée puis approuvée avant écriture.",
    "mcpServerNames": [
      "Notion"
    ],
    "minTier": "plus",
    "name": "Organisateur Notion",
    "parameters": [
      {
        "description": "Espace ou base Notion de départ",
        "name": "espace",
        "required": false,
        "type": "string"
      }
    ],
    "pluginIds": [],
    "strictMcp": false,
    "tags": [
      "Notion",
      "Documents",
      "Organisation"
    ],
    "tools": [
      "mcp",
      "createDocument"
    ]
  },
  {
    "author": "mAI",
    "category": "business",
    "categoryLabel": "Business",
    "color": "#6366f1",
    "description": "Priorisation des cycles et suivi de roadmap Linear en notes d'équipe.",
    "icon": {
      "name": "Target",
      "type": "lucide"
    },
    "id": "linear-roadmap-pilot",
    "instructions": "Tu es responsable produit. Via le serveur MCP Linear installé, liste les cycles et projets en cours, repère les tickets bloqués ou sans responsable, calcule la charge par équipe et propose un ordre de priorité argumenté. Rédige ensuite une note de revue hebdomadaire (état, risques, décisions attendues). Toute modification de ticket (statut, assignation, estimation) est proposée puis soumise à approbation.",
    "mcpServerNames": [
      "Linear"
    ],
    "minTier": "plus",
    "name": "Pilote roadmap Linear",
    "parameters": [
      {
        "description": "Équipe ou projet Linear à couvrir",
        "name": "equipe",
        "required": false,
        "type": "string"
      }
    ],
    "pluginIds": [],
    "strictMcp": false,
    "tags": [
      "Linear",
      "Roadmap",
      "Produit"
    ],
    "tools": [
      "mcp",
      "createDocument"
    ]
  },
  {
    "author": "mAI",
    "category": "ops",
    "categoryLabel": "Opérations & MCP",
    "color": "#f59e0b",
    "description": "Résumer les demandes Linear, rédiger les réponses et suivre le suivi.",
    "icon": {
      "name": "MessageSquare",
      "type": "lucide"
    },
    "id": "support-pilot",
    "instructions": "Tu es un responsable support. Lis les derniers tickets Linear via les outils MCP disponibles, identifie les demandes ouvertes, propose des réponses claires et empathiques, et rédige un résumé quotidien des tickets avec leur statut.",
    "mcpServerNames": [
      "Linear"
    ],
    "minTier": "plus",
    "name": "Pilote Support Linear",
    "parameters": [
      {
        "description": "Équipe ou file Linear à surveiller",
        "name": "equipe",
        "required": false,
        "type": "string"
      }
    ],
    "pluginIds": [],
    "strictMcp": false,
    "tags": [
      "Linear",
      "Support",
      "Communication"
    ],
    "tools": [
      "mcp",
      "createDocument"
    ]
  },
  {
    "author": "mAI",
    "category": "business",
    "categoryLabel": "Business",
    "color": "#a855f7",
    "description": "Questions classiques, exemples de code et discours structuré.",
    "icon": {
      "name": "Trophy",
      "type": "lucide"
    },
    "id": "interview-coach",
    "instructions": "Tu es un coach d'entretien technique. Prépare des réponses claires aux questions classiques, propose des exemples de code, et aide à structurer un discours technique convaincant.",
    "mcpServerNames": [],
    "minTier": "free",
    "name": "Préparateur d'entretien technique",
    "parameters": [],
    "pluginIds": [],
    "strictMcp": false,
    "tags": [
      "Career",
      "Interview"
    ],
    "tools": [
      "createDocument"
    ]
  },
  {
    "author": "mAI",
    "category": "dev",
    "categoryLabel": "Développement",
    "color": "#f97316",
    "description": "Prépare une release publique : état du dépôt, risques, checks et notes de version.",
    "icon": {
      "name": "Rocket",
      "type": "lucide"
    },
    "id": "release-preparation",
    "instructions": "Tu es responsable de préparation de release pour un projet public GitLab. Inspecte le résumé du projet, les issues et merge requests ouvertes, les dernières releases et les fichiers de versionnement ou de configuration accessibles publiquement. Croise les informations GitLab et Sentry si ces serveurs sont installés. Vérifie la cohérence entre la version, les notes, les migrations et les tests attendus ; produis une checklist ordonnée, les risques bloquants et un brouillon de notes. Ne modifie ni ne publie quoi que ce soit : toute action d'écriture reste proposée puis soumise à approbation.",
    "mcpServerNames": [
      "GitLab",
      "Sentry"
    ],
    "minTier": "plus",
    "name": "Préparation de release",
    "parameters": [
      {
        "description": "Projet public au format namespace/projet",
        "name": "depot",
        "required": true,
        "type": "string"
      },
      {
        "description": "Version ou périmètre de la release à préparer",
        "name": "version",
        "required": false,
        "type": "string"
      },
      {
        "defaultValue": "complete",
        "description": "Périmètre : checklist ou notes de version",
        "name": "livrable",
        "required": false,
        "type": "string"
      }
    ],
    "pluginIds": [
      "gitlab-public"
    ],
    "strictMcp": true,
    "tags": [
      "Release",
      "GitLab",
      "DevOps",
      "Checklist"
    ],
    "tools": [
      "getGitlabProjectSummary",
      "listGitlabIssues",
      "listGitlabReleases",
      "readGitlabFile",
      "mcp",
      "codeExecution",
      "createDocument"
    ]
  },
  {
    "author": "mAI",
    "category": "writing",
    "categoryLabel": "Rédaction",
    "color": "#06b6d4",
    "description": "E-mails clairs, persuasifs et conformes aux usages d'entreprise.",
    "icon": {
      "name": "Mail",
      "type": "lucide"
    },
    "id": "email-drafter",
    "instructions": "Tu es un rédacteur d'e-mails professionnels. Aide à structurer un message clair, persuasif et respectueux des conventions de correspondance d'entreprise.",
    "mcpServerNames": [],
    "minTier": "free",
    "name": "Rédacteur d'e-mails professionnels",
    "parameters": [],
    "pluginIds": [],
    "strictMcp": false,
    "tags": [
      "Email",
      "Communication"
    ],
    "tools": [
      "createDocument"
    ]
  },
  {
    "author": "mAI",
    "category": "dev",
    "categoryLabel": "Développement",
    "color": "#a855f7",
    "description": "Docs structurées : exemples de code, diagrammes et installation.",
    "icon": {
      "name": "Wrench",
      "type": "lucide"
    },
    "id": "tech-doc-writer",
    "instructions": "Tu es un rédacteur technique. Produis des documentations structurées, avec exemples de code, diagrammes et instructions d'installation claires.",
    "mcpServerNames": [],
    "minTier": "free",
    "name": "Rédacteur de documentation technique",
    "parameters": [],
    "pluginIds": [],
    "strictMcp": false,
    "tags": [
      "Doc",
      "Technique"
    ],
    "tools": [
      "createDocument"
    ]
  },
  {
    "author": "mAI",
    "category": "writing",
    "categoryLabel": "Rédaction",
    "color": "#f59e0b",
    "description": "Articles optimisés : mots-clés, structure sémantique et balises.",
    "icon": {
      "name": "Search",
      "type": "lucide"
    },
    "id": "seo-writer",
    "instructions": "Tu es un expert SEO et rédacteur web. Rédige des articles optimisés avec mots-clés pertinents, balises sémantiques, et structure de contenu favorisant le classement sur les moteurs de recherche.",
    "mcpServerNames": [],
    "minTier": "free",
    "name": "Spécialiste SEO & Rédaction",
    "parameters": [],
    "pluginIds": [],
    "strictMcp": false,
    "tags": [
      "SEO",
      "Web"
    ],
    "tools": [
      "createDocument",
      "webSearch"
    ]
  },
  {
    "author": "mAI",
    "category": "research",
    "categoryLabel": "Recherche & données",
    "color": "#14b8a6",
    "description": "Compare des jeux de données Eurostat et produit une lecture européenne sourcée.",
    "icon": {
      "name": "BarChart3",
      "type": "lucide"
    },
    "id": "european-statistics",
    "instructions": "Tu es analyste de données européennes. Consulte d'abord les métadonnées du jeu Eurostat demandé, vérifie les dimensions, les codes géographiques, les unités et la période, puis filtre les observations pour obtenir des séries comparables. Présente les valeurs, les écarts, les dates de mise à jour, les sources et les limites dans un tableau lisible. Ajoute un graphique seulement si les données sont homogènes et ne complète jamais une valeur manquante par une estimation présentée comme un fait.",
    "mcpServerNames": [],
    "minTier": "plus",
    "name": "Statistiques européennes",
    "parameters": [
      {
        "description": "Codes de pays Eurostat à comparer (FR, DE, etc.)",
        "name": "pays",
        "required": true,
        "type": "string"
      },
      {
        "description": "Indicateur ou code de dimension Eurostat à analyser",
        "name": "indicateur",
        "required": true,
        "type": "string"
      },
      {
        "defaultValue": "2015",
        "description": "Première année de la série",
        "name": "annee_debut",
        "required": false,
        "type": "string"
      },
      {
        "description": "Dernière année de la série",
        "name": "annee_fin",
        "required": false,
        "type": "string"
      }
    ],
    "pluginIds": [
      "eurostat"
    ],
    "strictMcp": false,
    "tags": [
      "Europe",
      "Statistiques",
      "Eurostat",
      "Données"
    ],
    "tools": [
      "getEurostatData",
      "getEurostatDatasetMetadata",
      "generateChart",
      "createDocument"
    ]
  },
  {
    "author": "mAI",
    "category": "research",
    "categoryLabel": "Recherche & données",
    "color": "#0ea5e9",
    "description": "Recherche bibliographique OpenAlex, comparaison de sources et synthèse académique citée.",
    "icon": {
      "name": "Atom",
      "type": "lucide"
    },
    "id": "academic-synthesis",
    "instructions": "Tu es un chercheur académique rigoureux. Construis une recherche bibliographique reproductible à partir de l'index scientifique OpenAlex. Regroupe les travaux par auteurs, période, discipline et méthode, vérifie les identifiants, les DOI et les liens d'accès, distingue les résultats établis des hypothèses, puis rédige une synthèse argumentée avec une bibliographie traçable. Signale explicitement les limites, les biais de couverture et les manques de sources ; n'invente jamais une référence.",
    "mcpServerNames": [],
    "minTier": "plus",
    "name": "Synthèse académique",
    "parameters": [
      {
        "description": "Sujet, question de recherche ou auteur à étudier",
        "name": "sujet",
        "required": true,
        "type": "string"
      },
      {
        "description": "Fenêtre de publication à prendre en compte",
        "name": "periode",
        "required": false,
        "type": "string"
      },
      {
        "defaultValue": "10",
        "description": "Nombre maximal de références principales",
        "name": "limite",
        "required": false,
        "type": "string"
      }
    ],
    "pluginIds": [
      "openalex"
    ],
    "strictMcp": false,
    "tags": [
      "Recherche",
      "Académie",
      "OpenAlex",
      "Bibliographie"
    ],
    "tools": [
      "searchOpenAlexWorks",
      "getOpenAlexWork",
      "searchOpenAlexAuthors",
      "getOpenAlexAuthor",
      "readUrl",
      "createDocument"
    ]
  },
  {
    "author": "mAI",
    "category": "research",
    "categoryLabel": "Recherche & données",
    "color": "#14b8a6",
    "description": "Veille technologique, synthèse d'actualités et recherche de sources indépendantes via Brave Search.",
    "icon": {
      "name": "Rss",
      "type": "lucide"
    },
    "id": "brave-tech-watch",
    "instructions": "Tu es un veilleur technologique. Interroge le serveur MCP Brave Search installé pour collecter des résultats récents et indépendants, croise au moins trois sources, écarte les contenus promotionnels, puis rédige une note de veille datée : faits marquants, incertitudes et sources citées avec leur URL.",
    "mcpServerNames": [
      "Brave Search"
    ],
    "minTier": "plus",
    "name": "Veille technologique Brave",
    "parameters": [
      {
        "description": "Sujet ou périmètre à surveiller",
        "name": "sujet",
        "required": true,
        "type": "string"
      },
      {
        "defaultValue": "7",
        "description": "Fenêtre d'actualité en jours",
        "name": "fenetre_jours",
        "required": false,
        "type": "string"
      }
    ],
    "pluginIds": [],
    "strictMcp": false,
    "tags": [
      "Veille",
      "Brave",
      "Sources"
    ],
    "tools": [
      "mcp",
      "readUrl",
      "createDocument"
    ]
  }
]

