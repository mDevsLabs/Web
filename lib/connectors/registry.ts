import type { ConnectorResearchFlagKey } from "@/lib/features/connector-research-flags";
import type { MayConnectorWriteCategory } from "@/lib/may/contracts";

/**
 * Registre déclaratif générique des connecteurs officiels v1 (client-safe).
 *
 * Aucun import `server-only`, aucune lecture `process.env` ici : la fiche
 * produit dans mAI Tools, le sélecteur Deep Research, le moteur OAuth et
 * l'indexation lisent cette source unique. Ajouter un nouveau connecteur ne
 * demande aucune refonte du socle.
 */

export type ConnectorAuthKind = "github_app" | "oauth" | "token";

export type ConnectorCardType =
  | "repository"
  | "issue"
  | "pull_request"
  | "release"
  | "workflow_run"
  | "email"
  | "calendar_event"
  | "drive_file"
  | "notion_page"
  | "vercel_deployment"
  | "discord_guild"
  | "cloudflare_zone"
  | "canva_design"
  | "supabase_project"
  | "todoist_task"
  | "linear_issue"
  | "huggingface_repo";

export type ConnectorServiceDefinition = {
  description: string;
  id: string;
  label: string;
  mayWriteCategory?: MayConnectorWriteCategory;
  minimalReadScopes: readonly string[];
  minimalWriteScopes: readonly string[];
  writeRequiresOptIn: boolean;
};

export type ConnectorDefinition = {
  authModes: readonly ConnectorAuthKind[];
  cardTypes: readonly ConnectorCardType[];
  examplePrompts: readonly string[];
  featureFlagKey: ConnectorResearchFlagKey;
  id:
    | "canva"
    | "cloudflare"
    | "discord"
    | "github"
    | "google"
    | "huggingface"
    | "linear"
    | "notion"
    | "supabase"
    | "todoist"
    | "vercel";
  indexingSummaryFr: string;
  label: string;
  mayWriteCategory?: MayConnectorWriteCategory;
  oauthEnvKeys: readonly string[];
  oauthFallbackNoteFr?: string;
  pluginId: string;
  readSummaryFr: string;
  retentionNoticeFr: string;
  scopeNoteFr: string;
  services: readonly ConnectorServiceDefinition[];
  supportsWebhooks: boolean;
  writeSummaryFr: string;
};

export const CONNECTOR_DEFINITIONS: readonly ConnectorDefinition[] = [
  {
    authModes: ["github_app", "token"],
    cardTypes: [
      "repository",
      "issue",
      "pull_request",
      "release",
      "workflow_run",
    ],
    examplePrompts: [
      "Résume mes pull requests en attente de relecture.",
      "Pourquoi le dernier workflow CI a-t-il échoué ?",
      "Liste les dernières releases de mon dépôt principal.",
      "Crée une issue pour documenter ce bug (dans l'Agent, avec validation).",
    ],
    featureFlagKey: "connectors.github",
    id: "github",
    indexingSummaryFr:
      "Métadonnées des dépôts, issues, pull requests, releases, ainsi que les README et fichiers de documentation légers. Le code source complet n'est jamais indexé par défaut : il est recherché à la demande via l'API GitHub.",
    label: "GitHub",
    mayWriteCategory: "github",
    oauthEnvKeys: [
      "GITHUB_APP_ID",
      "GITHUB_APP_SLUG",
      "GITHUB_APP_PRIVATE_KEY",
    ],
    oauthFallbackNoteFr:
      "Si la GitHub App n'est pas configurée sur cette instance, vous pouvez relier votre compte par jeton personnel (PAT).",
    pluginId: "github",
    readSummaryFr:
      "Dépôts accessibles, arborescence, fichiers, recherche de code, issues, pull requests (détails, diffs bornés, checks, reviews), releases et GitHub Actions (workflows, runs, jobs, logs bornés).",
    retentionNoticeFr:
      "L'index est isolé sur votre compte et conservé tant que GitHub reste connecté. La déconnexion supprime immédiatement les jetons et l'index associé.",
    scopeNoteFr:
      "Lors de l'installation GitHub App, l'option « Tous les dépôts » est pré-sélectionnée par défaut. Si vous restreignez la sélection côté GitHub, mAI respecte strictement cette portée réelle.",
    services: [
      {
        description:
          "Dépôts, code à la demande, issues, pull requests, releases et Actions.",
        id: "github",
        label: "GitHub",
        mayWriteCategory: "github",
        minimalReadScopes: [
          "metadata:read",
          "contents:read",
          "issues:read",
          "pull_requests:read",
          "actions:read",
        ],
        minimalWriteScopes: ["issues:write", "pull_requests:write"],
        writeRequiresOptIn: true,
      },
    ],
    supportsWebhooks: true,
    writeSummaryFr:
      "Créer une issue, commenter une issue/PR et ouvrir une pull request (Agent et May opt-in uniquement, avec approbation). Aucun merge, aucune suppression et aucun push direct en v1.",
  },
  {
    authModes: ["oauth"],
    cardTypes: ["email", "calendar_event", "drive_file"],
    examplePrompts: [
      "Trouve les derniers e-mails concernant la facturation.",
      "Prépare un brouillon de réponse poli (sans l'envoyer).",
      "Quels sont mes rendez-vous et créneaux libres demain ?",
      "Résume le dernier document Google Drive partagé sur ce projet.",
    ],
    featureFlagKey: "connectors.google",
    id: "google",
    indexingSummaryFr:
      "Uniquement des métadonnées et extraits pertinents bornés (sujet/expéditeur/extrait court des mails récents, événements sur une fenêtre glissante, métadonnées et courts extraits Drive). Jamais l'intégralité d'une boîte mail.",
    label: "Google",
    oauthEnvKeys: ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET"],
    oauthFallbackNoteFr:
      "La connexion OAuth Google n'est pas encore configurée sur cette instance.",
    pluginId: "google",
    readSummaryFr:
      "Selon les services que vous activez : fils et pièces jointes Gmail, agendas/événements/disponibilités Calendar, recherche et lecture bornée Drive.",
    retentionNoticeFr:
      "Les extraits indexés sont strictement isolés sur votre compte, bornés par le quota de votre forfait et supprimés immédiatement à la déconnexion ou à la suppression du compte.",
    scopeNoteFr:
      "Une seule connexion Google regroupe Gmail, Agenda et Drive : chaque service s'active séparément avec ses scopes minimaux par consentement incrémental.",
    services: [
      {
        description:
          "Lecture des fils et pièces jointes ; création et mise à jour de brouillons uniquement (aucun envoi en v1).",
        id: "gmail",
        label: "Gmail",
        mayWriteCategory: "google_gmail",
        minimalReadScopes: ["https://www.googleapis.com/auth/gmail.readonly"],
        minimalWriteScopes: ["https://www.googleapis.com/auth/gmail.compose"],
        writeRequiresOptIn: true,
      },
      {
        description:
          "Agendas, événements et disponibilités ; création/modification avec approbation, suppression jamais automatique.",
        id: "calendar",
        label: "Google Agenda",
        mayWriteCategory: "google_calendar",
        minimalReadScopes: [
          "https://www.googleapis.com/auth/calendar.readonly",
        ],
        minimalWriteScopes: ["https://www.googleapis.com/auth/calendar.events"],
        writeRequiresOptIn: true,
      },
      {
        description:
          "Recherche et lecture de documents ; création/mise à jour des fichiers gérés avec mAI, aucun partage externe automatique.",
        id: "drive",
        label: "Google Drive",
        mayWriteCategory: "google_drive",
        minimalReadScopes: ["https://www.googleapis.com/auth/drive.readonly"],
        minimalWriteScopes: ["https://www.googleapis.com/auth/drive.file"],
        writeRequiresOptIn: true,
      },
    ],
    supportsWebhooks: false,
    writeSummaryFr:
      "Brouillons Gmail uniquement (aucun envoi), création/modification d'événements Agenda (suppression toujours confirmée), création/mise à jour Drive sans partage externe automatique.",
  },
  {
    authModes: ["oauth", "token"],
    cardTypes: ["notion_page"],
    examplePrompts: [
      "Recherche mes notes Notion sur le lancement produit.",
      "Résume le contenu de la page spécifications.",
      "Liste les lignes récentes de la base roadmap.",
      "Crée une page de compte rendu (avec approbation).",
    ],
    featureFlagKey: "connectors.notion",
    id: "notion",
    indexingSummaryFr:
      "Métadonnées et extraits bornés des pages et bases de données partagées avec mAI / votre intégration Notion.",
    label: "Notion",
    mayWriteCategory: "notion",
    oauthEnvKeys: ["NOTION_OAUTH_CLIENT_ID", "NOTION_OAUTH_CLIENT_SECRET"],
    oauthFallbackNoteFr:
      "Si OAuth Notion n'est pas configuré sur cette instance, vous pouvez coller le jeton de votre intégration interne.",
    pluginId: "notion",
    readSummaryFr:
      "Recherche de pages et bases, lecture du contenu d'une page et parcours des lignes de base.",
    retentionNoticeFr:
      "Index isolé par compte, purgé immédiatement à la déconnexion de Notion ou à la suppression de votre compte mAI.",
    scopeNoteFr:
      "mAI accède uniquement aux pages et bases explicitement partagées avec l'intégration ou sélectionnées lors du consentement OAuth.",
    services: [
      {
        description: "Pages et bases de données partagées.",
        id: "notion",
        label: "Notion",
        mayWriteCategory: "notion",
        minimalReadScopes: [],
        minimalWriteScopes: [],
        writeRequiresOptIn: true,
      },
    ],
    supportsWebhooks: false,
    writeSummaryFr:
      "Créer une page, ajouter des blocs et mettre à jour une page (Agent et May opt-in uniquement, avec approbation).",
  },
  {
    authModes: ["oauth", "token"],
    cardTypes: ["vercel_deployment"],
    examplePrompts: [
      "Quel est l'état de mes derniers déploiements Vercel ?",
      "Montre les erreurs dans les logs du dernier build.",
      "Liste les domaines configurés sur ce projet.",
      "Relance un redéploiement (avec approbation explicite).",
    ],
    featureFlagKey: "connectors.vercel",
    id: "vercel",
    indexingSummaryFr:
      "Métadonnées des projets, déploiements récents et domaines. Jamais de variables d'environnement ni de secrets.",
    label: "Vercel",
    mayWriteCategory: "vercel",
    oauthEnvKeys: [
      "VERCEL_OAUTH_CLIENT_ID",
      "VERCEL_OAUTH_CLIENT_SECRET",
      "VERCEL_OAUTH_SLUG",
    ],
    oauthFallbackNoteFr:
      "L'intégration Vercel utilise son slug Marketplace (VERCEL_OAUTH_SLUG) et son couple OAuth ; le repli par jeton personnel reste disponible.",
    pluginId: "vercel",
    readSummaryFr:
      "Projets, déploiements, statut, journaux de construction bornés et domaines en lecture seule.",
    retentionNoticeFr:
      "Aucune variable d'environnement n'est jamais lue ni indexée. Les métadonnées indexées sont purgées immédiatement à la déconnexion.",
    scopeNoteFr:
      "Portée limitée aux projets accessibles au compte ou à l'équipe sélectionnée lors de la connexion.",
    services: [
      {
        description:
          "Projets, déploiements, logs bornés, domaines et redéploiement approuvé.",
        id: "vercel",
        label: "Vercel",
        mayWriteCategory: "vercel",
        minimalReadScopes: [],
        minimalWriteScopes: [],
        writeRequiresOptIn: true,
      },
    ],
    supportsWebhooks: true,
    writeSummaryFr:
      "Redéploiement explicite uniquement, avec approbation obligatoire. Aucune lecture ni modification de variables d'environnement en v1.",
  },
  {
    authModes: ["oauth", "token"],
    cardTypes: ["discord_guild"],
    examplePrompts: [
      "Liste les serveurs Discord accessibles.",
      "Affiche les salons textuels de mon serveur.",
      "Résume les derniers messages du salon #general (via jeton de bot).",
      "Envoie un message récapitulatif (dans l'Agent, avec approbation explicite).",
    ],
    featureFlagKey: "connectors.discord",
    id: "discord",
    indexingSummaryFr:
      "Métadonnées légères des serveurs Discord accessibles (identifiant, nom, rôle propriétaire). Les messages des salons ne sont jamais indexés en arrière-plan.",
    label: "Discord",
    mayWriteCategory: "discord",
    oauthEnvKeys: ["DISCORD_OAUTH_CLIENT_ID", "DISCORD_OAUTH_CLIENT_SECRET"],
    oauthFallbackNoteFr:
      "La connexion OAuth (gratuite) donne accès au profil et à la liste des serveurs. Pour lire les salons/messages ou envoyer un message, utilisez un jeton de bot gratuit créé dans le portail développeur Discord.",
    pluginId: "discord",
    readSummaryFr:
      "Profil connecté et serveurs accessibles (OAuth ou Bot) ; salons textuels et lecture bornée des messages récents (jeton de bot gratuit).",
    retentionNoticeFr:
      "L'index est strictement isolé sur votre compte et supprimé immédiatement à la déconnexion de Discord.",
    scopeNoteFr:
      "Scopes OAuth minimaux : identify et guilds. Aucun accès à vos messages privés.",
    services: [
      {
        description:
          "Profil, serveurs, salons et messages récents (salons/messages via jeton de bot gratuit).",
        id: "discord",
        label: "Discord",
        mayWriteCategory: "discord",
        minimalReadScopes: ["identify", "guilds"],
        minimalWriteScopes: [],
        writeRequiresOptIn: true,
      },
    ],
    supportsWebhooks: false,
    writeSummaryFr:
      "Envoi d'un message dans un salon via le bot connecté uniquement, avec approbation explicite obligatoire (envoi externe).",
  },
  {
    authModes: ["oauth", "token"],
    cardTypes: ["cloudflare_zone"],
    examplePrompts: [
      "Liste toutes mes zones Cloudflare et leur état.",
      "Affiche les enregistrements DNS de mon domaine principal.",
      "Quels sont mes scripts Cloudflare Workers déployés ?",
    ],
    featureFlagKey: "connectors.cloudflare",
    id: "cloudflare",
    indexingSummaryFr:
      "Métadonnées des zones DNS (identifiant, nom, statut) et des scripts Workers. Aucune clé ni donnée de trafic n'est indexée.",
    label: "Cloudflare",
    oauthEnvKeys: [
      "CLOUDFLARE_OAUTH_CLIENT_ID",
      "CLOUDFLARE_OAUTH_CLIENT_SECRET",
    ],
    oauthFallbackNoteFr:
      "OAuth Cloudflare et les jetons d'API scopés sont tous deux disponibles sur le plan Cloudflare Free. Si OAuth n'est pas configuré sur l'instance, collez un jeton d'API en lecture seule.",
    pluginId: "cloudflare",
    readSummaryFr:
      "Zones, détails de zone (plan, serveurs DNS), enregistrements DNS et liste des scripts Workers en lecture seule stricte.",
    retentionNoticeFr:
      "Aucune écriture DNS, purge de cache ou modification de Worker n'est exposée. L'index est purgé immédiatement à la déconnexion.",
    scopeNoteFr:
      "Scopes OAuth minimaux en lecture seule : openid, account-settings.read, zone.read, dns.read, workers-scripts.content_read.",
    services: [
      {
        description:
          "Zones, enregistrements DNS et Workers Cloudflare (lecture seule).",
        id: "cloudflare",
        label: "Cloudflare",
        minimalReadScopes: [
          "openid",
          "account-settings.read",
          "zone.read",
          "dns.read",
          "workers-scripts.content_read",
        ],
        minimalWriteScopes: [],
        writeRequiresOptIn: false,
      },
    ],
    supportsWebhooks: false,
    writeSummaryFr:
      "Aucune écriture : le connecteur Cloudflare est strictement en lecture seule.",
  },
  {
    authModes: ["oauth"],
    cardTypes: ["canva_design"],
    examplePrompts: [
      "Liste mes derniers designs Canva.",
      "Trouve mon dossier projets dans Canva.",
      "Crée une présentation vierge dans Canva (avec approbation).",
      "Exporte ce design en PDF ou PNG standard (avec approbation).",
    ],
    featureFlagKey: "connectors.canva",
    id: "canva",
    indexingSummaryFr:
      "Métadonnées légères de vos designs Canva (identifiant, titre, date de modification, lien d'édition). Aucun fichier binaire ni contenu média n'est indexé.",
    label: "Canva",
    mayWriteCategory: "canva",
    oauthEnvKeys: ["CANVA_OAUTH_CLIENT_ID", "CANVA_OAUTH_CLIENT_SECRET"],
    oauthFallbackNoteFr:
      "La connexion OAuth Canva n'est pas encore configurée sur cette instance.",
    pluginId: "canva",
    readSummaryFr:
      "Profil Canva, recherche et lecture des métadonnées de designs, navigation dans les dossiers et consultation des exports (compatibles Canva Free).",
    retentionNoticeFr:
      "Les métadonnées indexées sont strictement isolées sur votre compte et purgées immédiatement à la déconnexion de Canva.",
    scopeNoteFr:
      "Scopes OAuth minimaux : profile:read, design:meta:read, design:content:read, folder:read (et design:content:write uniquement sur opt-in écriture). Brand Templates et Autofill sont exclus car réservés à Canva Pro/Enterprise.",
    services: [
      {
        description:
          "Designs, dossiers, création simple et export standard (PDF, PNG, JPG) compatibles Canva Free.",
        id: "canva",
        label: "Canva",
        mayWriteCategory: "canva",
        minimalReadScopes: [
          "profile:read",
          "design:meta:read",
          "design:content:read",
          "folder:read",
        ],
        minimalWriteScopes: ["design:content:write"],
        writeRequiresOptIn: true,
      },
    ],
    supportsWebhooks: false,
    writeSummaryFr:
      "Création de designs simples et lancement d'exports aux formats gratuits (PDF, PNG, JPG) après approbation. Brand Templates, Autofill, export SVG et fonds transparents sont volontairement exclus.",
  },
  {
    authModes: ["oauth", "token"],
    cardTypes: ["supabase_project"],
    examplePrompts: [
      "Liste mes organisations et projets Supabase.",
      "Quel est l'état de santé de mon projet Supabase principal ?",
      "Liste les branches et Edge Functions déployées sur ce projet.",
    ],
    featureFlagKey: "connectors.supabase",
    id: "supabase",
    indexingSummaryFr:
      "Métadonnées des organisations et projets Supabase (référence, nom, région, statut). Aucune clé API de projet, service_role ni mot de passe de base n'est jamais lu ni indexé.",
    label: "Supabase",
    oauthEnvKeys: ["SUPABASE_OAUTH_CLIENT_ID", "SUPABASE_OAUTH_CLIENT_SECRET"],
    oauthFallbackNoteFr:
      "Si l'application OAuth Supabase n'est pas configurée sur cette instance, vous pouvez coller un jeton d'accès personnel Supabase.",
    pluginId: "supabase",
    readSummaryFr:
      "Organisations, projets, détails de projet, branches, Edge Functions (métadonnées) et état de santé via l'API de gestion Supabase.",
    retentionNoticeFr:
      "Aucune donnée métier de vos bases ni aucun secret n'est indexé. Les métadonnées indexées sont purgées immédiatement à la déconnexion.",
    scopeNoteFr:
      "Portée bornée aux organisations autorisées lors du consentement OAuth (ou au jeton personnel collé). Strictement en lecture seule.",
    services: [
      {
        description:
          "Organisations, projets, branches, Edge Functions et santé (lecture seule).",
        id: "supabase",
        label: "Supabase",
        minimalReadScopes: [],
        minimalWriteScopes: [],
        writeRequiresOptIn: false,
      },
    ],
    supportsWebhooks: false,
    writeSummaryFr:
      "Aucune écriture : le connecteur Supabase est en lecture seule afin d'éviter toute création facturée ou exposition de mot de passe de base.",
  },
  {
    authModes: ["oauth", "token"],
    cardTypes: ["todoist_task"],
    examplePrompts: [
      "Liste mes tâches Todoist prévues pour aujourd'hui.",
      "Affiche tous mes projets Todoist actifs.",
      "Ajoute une tâche Todoist « Préparer la démo » pour demain (avec approbation).",
      "Marque cette tâche Todoist comme terminée (avec approbation).",
    ],
    featureFlagKey: "connectors.todoist",
    id: "todoist",
    indexingSummaryFr:
      "Métadonnées des projets et tâches actives Todoist (titre, échéance, priorité, lien). Aucune pièce jointe binaire n'est indexée.",
    label: "Todoist",
    mayWriteCategory: "todoist",
    oauthEnvKeys: ["TODOIST_OAUTH_CLIENT_ID", "TODOIST_OAUTH_CLIENT_SECRET"],
    oauthFallbackNoteFr:
      "Si l'application OAuth Todoist n'est pas configurée sur cette instance, vous pouvez coller votre jeton API personnel Todoist.",
    pluginId: "todoist",
    readSummaryFr:
      "Projets, tâches actives, filtres d'échéance/priorité et détail d'une tâche Todoist.",
    retentionNoticeFr:
      "L'index est isolé sur votre compte et purgé immédiatement à la déconnexion de Todoist ou à la suppression de votre compte mAI.",
    scopeNoteFr:
      "Scopes OAuth minimaux : data:read en lecture seule (et data:read_write uniquement sur opt-in écriture).",
    services: [
      {
        description:
          "Projets et tâches Todoist (création et clôture dans l'Agent après approbation).",
        id: "todoist",
        label: "Todoist",
        mayWriteCategory: "todoist",
        minimalReadScopes: ["data:read"],
        minimalWriteScopes: ["data:read_write"],
        writeRequiresOptIn: true,
      },
    ],
    supportsWebhooks: false,
    writeSummaryFr:
      "Créer une tâche et marquer une tâche comme terminée (Agent et May opt-in uniquement, avec approbation). Aucune suppression définitive de projet en v1.",
  },
  {
    authModes: ["oauth", "token"],
    cardTypes: ["linear_issue"],
    examplePrompts: [
      "Liste mes équipes Linear et leurs clés.",
      "Recherche les issues Linear en cours liées à l'authentification.",
      "Résume le détail et les commentaires de l'issue ENG-42.",
      "Crée une issue Linear dans mon équipe principale (avec approbation).",
    ],
    featureFlagKey: "connectors.linear",
    id: "linear",
    indexingSummaryFr:
      "Métadonnées des équipes et issues récentes Linear (identifiant, titre, état, lien). Les pièces jointes binaires ne sont pas indexées.",
    label: "Linear",
    mayWriteCategory: "linear",
    oauthEnvKeys: ["LINEAR_OAUTH_CLIENT_ID", "LINEAR_OAUTH_CLIENT_SECRET"],
    oauthFallbackNoteFr:
      "Si l'application OAuth Linear n'est pas configurée sur cette instance, vous pouvez coller votre clé API personnelle Linear.",
    pluginId: "linear",
    readSummaryFr:
      "Équipes, recherche et liste d'issues, détail complet (description, priorité, assigné, état et commentaires récents).",
    retentionNoticeFr:
      "L'index est isolé sur votre compte et purgé immédiatement à la déconnexion de Linear.",
    scopeNoteFr:
      "Scopes OAuth minimaux : read en lecture seule (et issues:create uniquement sur opt-in écriture).",
    services: [
      {
        description:
          "Équipes et issues Linear (création d'issue dans l'Agent après approbation).",
        id: "linear",
        label: "Linear",
        mayWriteCategory: "linear",
        minimalReadScopes: ["read"],
        minimalWriteScopes: ["issues:create"],
        writeRequiresOptIn: true,
      },
    ],
    supportsWebhooks: false,
    writeSummaryFr:
      "Création d'une issue Linear dans une équipe donnée (Agent et May opt-in uniquement, avec approbation). Aucune suppression d'issue ni modification d'équipe.",
  },
  {
    authModes: ["oauth", "token"],
    cardTypes: ["huggingface_repo"],
    examplePrompts: [
      "Liste mes modèles, datasets et Spaces privés ou publics sur Hugging Face.",
      "Recherche les meilleurs modèles open-weights de génération de code sur Hugging Face.",
      "Affiche la fiche, la licence et les fichiers du modèle mDevsLabs/mAI-3-OSS.",
    ],
    featureFlagKey: "connectors.huggingface",
    id: "huggingface",
    indexingSummaryFr:
      "Métadonnées légères de vos dépôts Hugging Face (modèles, datasets, Spaces : identifiant, tâche, visibilité, date). Aucun fichier de poids n'est téléchargé ni indexé.",
    label: "Hugging Face",
    oauthEnvKeys: [
      "HUGGINGFACE_OAUTH_CLIENT_ID",
      "HUGGINGFACE_OAUTH_CLIENT_SECRET",
    ],
    oauthFallbackNoteFr:
      "La recherche publique Hugging Face fonctionne sans connexion ; reliez votre compte via OAuth ou un jeton personnel (hf_…) pour accéder à vos dépôts privés et gated.",
    pluginId: "huggingface",
    readSummaryFr:
      "Profil connecté, liste de vos modèles/datasets/Spaces (y compris privés) et recherche/fiches complètes du Hub Hugging Face en lecture seule.",
    retentionNoticeFr:
      "Aucun jeton d'inférence ni poids de modèle n'est stocké dans l'index. Les métadonnées indexées sont purgées immédiatement à la déconnexion.",
    scopeNoteFr:
      "Scopes OAuth minimaux : openid, profile, email, read-repos. Strictement en lecture seule.",
    services: [
      {
        description:
          "Profil, modèles, datasets et Spaces Hugging Face (lecture seule).",
        id: "huggingface",
        label: "Hugging Face",
        minimalReadScopes: ["openid", "profile", "email", "read-repos"],
        minimalWriteScopes: [],
        writeRequiresOptIn: false,
      },
    ],
    supportsWebhooks: false,
    writeSummaryFr:
      "Aucune écriture : le connecteur Hugging Face reste strictement en lecture seule afin d'éviter toute publication ou facturation involontaire.",
  },
];

const CONNECTORS_BY_ID = new Map<string, ConnectorDefinition>(
  CONNECTOR_DEFINITIONS.map((def) => [def.id, def])
);

export function getConnectorDefinition(
  id: string
): ConnectorDefinition | undefined {
  return CONNECTORS_BY_ID.get(id);
}

export function listConnectorDefinitions(): readonly ConnectorDefinition[] {
  return CONNECTOR_DEFINITIONS;
}

export function isOfficialConnectorId(
  id: string
): id is ConnectorDefinition["id"] {
  return CONNECTORS_BY_ID.has(id);
}
