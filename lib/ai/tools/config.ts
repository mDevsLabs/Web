import {
  AtomIcon,
  BarChart3Icon,
  BookOpenIcon,
  BotIcon,
  BrainIcon,
  CalculatorIcon,
  CalendarIcon,
  CalendarPlusIcon,
  CameraIcon,
  CloudSunIcon,
  CoinsIcon,
  FileJsonIcon,
  FileSearchIcon,
  FileTextIcon,
  GaugeIcon,
  GithubIcon,
  GlobeIcon,
  HelpCircleIcon,
  ImageIcon,
  ImagePlusIcon,
  KeyRoundIcon,
  LightbulbIcon,
  LineChartIcon,
  MusicIcon,
  NotebookIcon,
  PencilIcon,
  PlayIcon,
  PodcastIcon,
  PuzzleIcon,
  QrCodeIcon,
  ScaleIcon,
  SparklesIcon,
  UserRoundIcon,
  UsersIcon,
  Volume2Icon,
  WaypointsIcon,
  WrenchIcon,
} from "@mdevs/icons";
import type { ComponentType } from "react";

// Source unique : `lib/ai/tools/ids.ts` distingue les outils réellement
// implémentés par `createChatTools` (NATIVE_TOOL_IDS) de ceux livrés par un
// plugin (PLUGIN_PROVIDED_TOOL_IDS), tout en exposant la liste complète des
// identifiants sélectionnables dans l'interface.
import { type ChatToolId, TOOL_IDS } from "./ids";

export { TOOL_SYSTEM_HINTS } from "./hints";
export { TOOL_IDS };

export type NativeToolId = ChatToolId;

// Un identifiant d'outil sélectionnable : outil natif (menu +, skills,
// planification) ou outil fourni par un plugin installé. Le `string & {}`
// préserve l'autocomplétion des identifiants natifs tout en acceptant les
// identifiants dynamiques des plugins.
export type ToolId = NativeToolId | (string & {});

export type ToolMeta = {
  id: ToolId;
  label: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
  isArtifact?: boolean;
  // « plugin » : l'outil n'est pas instancié par `createChatTools` mais fourni
  // par un plugin installable (réservé aux forfaits payants).
  providedBy?: "native" | "plugin";
};

export const TOOLS_META: Record<ToolId, ToolMeta> = {
  askUser: {
    description:
      "Formulaire interactif de questions (1 à 10 questions, choix unique ou multiple avec saisie personnalisée) pour préciser un besoin ou recueillir les préférences de l'utilisateur.",
    icon: HelpCircleIcon as any,
    id: "askUser",
    label: "Questions à l'utilisateur",
  },
  audioGenerate: {
    description:
      "Transforme un texte en voix ou extrait audio, avec choix de la voix et du style. À activer pour écouter un contenu, créer une narration, un podcast ou un doublage.",
    icon: Volume2Icon as any,
    id: "audioGenerate",
    label: "Générer audio",
  },
  audioPodcast: {
    description:
      "Transforme un document, un projet ou un sujet en débat audio animé entre deux intervenants virtuels (format podcast NotebookLM), joué dans un lecteur dédié.",
    icon: PodcastIcon as any,
    id: "audioPodcast",
    label: "Podcast dual-voice",
  },
  calculator: {
    description:
      "Calcule avec précision : arithmétique, trigonométrie, logarithmes, pourcentages et conversions d'unités (longueur, masse, température…). À activer dès qu'un calcul exact est requis.",
    icon: CalculatorIcon as any,
    id: "calculator",
    label: "Calculatrice",
  },
  calendarReminder: {
    description:
      "Détecte une date, une réunion ou une échéance dans la discussion et crée un événement téléchargeable (.ics) avec liens Google Calendar et Outlook pré-remplis.",
    icon: CalendarPlusIcon as any,
    id: "calendarReminder",
    label: "Rappel d'agenda",
  },
  codeExecution: {
    description:
      "Écrit puis exécute du code Python ou JavaScript dans le navigateur (Pyodide). À activer pour tester un algorithme, traiter des données ou vérifier un résultat.",
    icon: PlayIcon as any,
    id: "codeExecution",
    label: "Exécuter code",
  },
  createDocument: {
    description:
      "Crée un artefact consultable à côté du chat : document texte, code, feuille de calcul ou page HTML. À activer pour tout contenu long ou structuré.",
    icon: FileTextIcon as any,
    id: "createDocument",
    isArtifact: true,
    label: "Créer document",
  },
  cryptoTools: {
    description:
      "Boîte à outils développeur sécurisée : hashage SHA-256/384/512 et bcrypt, décodage et vérification de JWT, génération de secrets aléatoires, test de regex et formatage SQL.",
    icon: KeyRoundIcon as any,
    id: "cryptoTools",
    label: "Outils crypto & dev",
  },
  currencyConverter: {
    description:
      "Convertit des devises (EUR, USD, GBP, JPY, etc.) et cryptomonnaies (BTC, ETH, SOL) en temps réel avec les taux de change actualisés.",
    icon: CoinsIcon as any,
    id: "currencyConverter",
    label: "Convertisseur devises",
  },
  dateTime: {
    description:
      "Indique l'heure et la date actuelles, convertit entre fuseaux horaires, calcule des écarts et formate. À activer pour toute question sur le temps réel ou un calendrier.",
    icon: CalendarIcon as any,
    id: "dateTime",
    label: "Date & heure",
  },
  documentParser: {
    description:
      "Analyse avancée d'un document joint (PDF, DOCX, CSV) : extraction sémantique du texte par pages/chapitres et détection des tableaux, exportables vers le tableur interactif.",
    icon: FileSearchIcon as any,
    id: "documentParser",
    label: "Analyser document",
  },
  editDocument: {
    description:
      "Modifie précisément un passage d'un artefact existant sans réécrire le reste. À activer pour corriger ou ajuster un document ouvert.",
    icon: PencilIcon as any,
    id: "editDocument",
    isArtifact: true,
    label: "Éditer document",
  },
  generateChart: {
    description:
      "Génère un graphique visuel (barres, camembert, anneau) au format SVG à partir de données numériques. Idéal pour visualiser des métriques ou statistiques.",
    icon: BarChart3Icon as any,
    id: "generateChart",
    label: "Générer graphique",
  },
  generateDiagram: {
    description:
      "Génère un diagramme interactif (architecture, séquence, flowchart, mindmap, gantt…) en syntaxe Mermaid ou PlantUML, rendu dans le chat avec zoom, pan et export PNG/SVG.",
    icon: WaypointsIcon as any,
    id: "generateDiagram",
    label: "Générer diagramme",
  },
  getAccountProfile: {
    description:
      "Consulte les informations sûres de votre compte mAI (nom d'utilisateur, avatar défini ou non, forfait actuel, téléphone masqué).",
    icon: UserRoundIcon as any,
    id: "getAccountProfile",
    label: "Mon profil",
  },
  getAccountUsage: {
    description:
      "Affiche votre forfait (Free/Plus/Pro/Max) et votre consommation : tokens IA hebdomadaires, images générées du jour, synthèse vocale et stockage cloud, avec jauges et dates de réinitialisation.",
    icon: GaugeIcon as any,
    id: "getAccountUsage",
    label: "Consommation & forfait",
  },
  getConversationsByDate: {
    description:
      "Compte le nombre exact de conversations créées sur un jour précis ou une période (détail Chat, Agent, Plan, May et titres récents).",
    icon: CalendarIcon as any,
    id: "getConversationsByDate",
    label: "Conversations par date",
  },
  getUsageStats: {
    description:
      "Analyse l'historique de consommation : tokens dans le temps (texte, image, audio), conversations créées par mode et classement des modèles. Les images sont comptées en nombre de générations, pas en tokens.",
    icon: LineChartIcon as any,
    id: "getUsageStats",
    label: "Analyser mes statistiques",
  },
  fetchRss: {
    description: "Lit les derniers articles d'un flux RSS ou Atom public.",
    icon: GlobeIcon as any,
    id: "fetchRss",
    label: "Lire flux RSS",
  },
  listAgents: {
    description: "Liste vos modèles d'agents / bots personnalisés.",
    icon: BotIcon as any,
    id: "listAgents",
    label: "Mes agents",
  },
  listNotifications: {
    description: "Consulte vos notifications récentes mAI et Vibe.",
    icon: LightbulbIcon as any,
    id: "listNotifications",
    label: "Notifications",
  },
  listPlanning: {
    description: "Liste vos envois et tâches planifiés dans mAI Planning.",
    icon: CalendarIcon as any,
    id: "listPlanning",
    label: "Mes planifications",
  },
  listSearchAlerts: {
    description: "Liste vos alertes de veille actives mAI Search.",
    icon: GlobeIcon as any,
    id: "listSearchAlerts",
    label: "Alertes de veille",
  },
  listSkills: {
    description: "Liste vos Skills (compétences) configurés dans mAI.",
    icon: PuzzleIcon as any,
    id: "listSkills",
    label: "Mes Skills",
  },
  managePlanning: {
    description:
      "Crée ou supprime un envoi planifié (approbation explicite obligatoire).",
    icon: CalendarPlusIcon as any,
    id: "managePlanning",
    label: "Gérer la planification",
  },
  manageSearchAlerts: {
    description:
      "Crée, met en pause ou supprime une veille mAI Search (approbation explicite obligatoire).",
    icon: GlobeIcon as any,
    id: "manageSearchAlerts",
    label: "Gérer les veilles",
  },
  quizzlyCreateQuiz: {
    description:
      "Crée un quiz personnalisé dans Quizzly (approbation explicite obligatoire).",
    icon: SparklesIcon as any,
    id: "quizzlyCreateQuiz",
    label: "Créer un quiz Quizzly",
  },
  quizzlyProfile: {
    description:
      "Consulte votre profil Quizzly (niveau, XP, série, cœurs, gemmes, ligue).",
    icon: SparklesIcon as any,
    id: "quizzlyProfile",
    label: "Profil Quizzly",
  },
  quizzlyQuests: {
    description:
      "Affiche vos quêtes Quizzly quotidiennes et hebdomadaires et leur avancement.",
    icon: SparklesIcon as any,
    id: "quizzlyQuests",
    label: "Quêtes Quizzly",
  },
  quizzlyStats: {
    description:
      "Analyse vos statistiques détaillées Quizzly (progression, réussite, succès, SRS).",
    icon: BarChart3Icon as any,
    id: "quizzlyStats",
    label: "Statistiques Quizzly",
  },
  searchWorkspace: {
    description:
      "Recherche dans vos conversations, documents/Pages et projets mAI.",
    icon: FileSearchIcon as any,
    id: "searchWorkspace",
    label: "Rechercher dans mAI",
  },
  textStats: {
    description:
      "Calcule des statistiques précises sur un texte (mots, phrases, temps de lecture).",
    icon: FileTextIcon as any,
    id: "textStats",
    label: "Statistiques de texte",
  },
  vibeAnalytics: {
    description:
      "Analyse votre audience, meilleurs créneaux, formats, hashtags et performances Vibe.",
    icon: LineChartIcon as any,
    id: "vibeAnalytics",
    label: "Analytics Vibe",
  },
  vibeCreatePost: {
    description: "Publie un post sur Vibe (approbation explicite obligatoire).",
    icon: UsersIcon as any,
    id: "vibeCreatePost",
    label: "Publier sur Vibe",
  },
  vibeInteract: {
    description:
      "Like, favori, suivi ou suppression sur Vibe (approbation explicite obligatoire).",
    icon: UsersIcon as any,
    id: "vibeInteract",
    label: "Interagir sur Vibe",
  },
  vibeSearch: {
    description: "Recherche des posts ou consulte les tendances sur Vibe.",
    icon: UsersIcon as any,
    id: "vibeSearch",
    label: "Recherche & tendances Vibe",
  },
  vibeSendMessage: {
    description:
      "Envoie un message privé sur Vibe (approbation explicite obligatoire).",
    icon: UsersIcon as any,
    id: "vibeSendMessage",
    label: "Message privé Vibe",
  },
  vibeStats: {
    description:
      "Consulte votre profil, statistiques de compte et notifications Vibe.",
    icon: UsersIcon as any,
    id: "vibeStats",
    label: "Compte & stats Vibe",
  },
  getWeather: {
    description:
      "Fournit la météo actuelle et les prévisions de 1 à 7 jours pour une ville ou des coordonnées. À activer pour toute question sur le climat ou les conditions du jour.",
    icon: CloudSunIcon as any,
    id: "getWeather",
    label: "Météo",
    providedBy: "plugin",
  },
  imageGenerate: {
    description:
      "Génère une illustration à partir d'une description via mAI Studio. À activer pour créer, dessiner ou visualiser une image (soumis au quota journalier).",
    icon: ImageIcon as any,
    id: "imageGenerate",
    label: "Générer image",
  },
  memory: {
    description:
      "Retient durablement des informations sur vous (préférences, contexte, faits) et les réutilise. Consultable et modifiable dans l'onglet Mémoire des paramètres.",
    icon: BrainIcon as any,
    id: "memory",
    label: "Mémoire",
  },
  note: {
    description:
      "Produit une note structurée prête à télécharger : markdown, texte, JSON, CSV, HTML ou code. À activer quand un fichier propre vaut mieux qu'une réponse dans le chat.",
    icon: NotebookIcon as any,
    id: "note",
    label: "Créer note",
  },
  qrCodeGenerator: {
    description:
      "Génère un QR Code vectoriel haute résolution (SVG/PNG) pour un lien, texte, carte vCard ou Wi-Fi.",
    icon: QrCodeIcon as any,
    id: "qrCodeGenerator",
    label: "Générer QR Code",
  },
  readUrl: {
    description:
      "Extrait et lit le contenu textuel propre d'une page Web ou d'une documentation technique à partir de son URL en ignorant les menus et éléments parasites.",
    icon: BookOpenIcon as any,
    id: "readUrl",
    label: "Lire page Web / Doc",
  },
  searchArxiv: {
    description:
      "Recherche des prépublications scientifiques sur arXiv : IA, informatique, mathématiques, physique et biologie quantitative, avec auteurs, catégories et PDF. À activer pour une question de recherche primaire, en rappelant qu'un préprint n'est pas relu par les pairs.",
    icon: AtomIcon as any,
    id: "searchArxiv",
    label: "Recherche arXiv",
  },
  searchGithub: {
    description:
      "Recherche des dépôts, issues et pull requests publics sur GitHub, sans jeton : trouvez une bibliothèque, un projet open source ou un bug connu. Aucun accès aux dépôts privés, qui relèvent du plugin GitHub.",
    icon: GithubIcon as any,
    id: "searchGithub",
    label: "Recherche GitHub",
  },
  requestSuggestions: {
    description:
      "Analyse un artefact ouvert et propose des améliorations concrètes de structure, de clarté et de style. À activer sur demande explicite de retours.",
    icon: LightbulbIcon as any,
    id: "requestSuggestions",
    label: "Suggestions",
  },
  updateAccountProfile: {
    description:
      "Prépare la modification de votre nom d'utilisateur et/ou de votre numéro de téléphone. Rien n'est appliqué sans votre accord : une carte de confirmation affiche les valeurs avant → après et vous y saisissez vous-même votre mot de passe, qui n'est jamais transmis à l'IA.",
    icon: UserRoundIcon as any,
    id: "updateAccountProfile",
    label: "Modifier mon profil",
  },
  updateDocument: {
    description:
      "Réécrit intégralement un artefact existant en conservant son titre. À activer pour une refonte complète ; préférer « Éditer document » pour des ajustements ponctuels.",
    icon: FileTextIcon as any,
    id: "updateDocument",
    isArtifact: true,
    label: "Réécrire document",
  },
  updateProfilePicture: {
    description:
      "Prépare le changement de votre photo de profil à partir d'une image jointe ou d'une URL HTTPS. Rien n'est appliqué sans votre accord : une carte affiche l'aperçu de l'image, son origine et l'action ; confirmez-y le changement (valable uniquement pour cette image exacte).",
    icon: ImagePlusIcon as any,
    id: "updateProfilePicture",
    label: "Changer ma photo",
  },
  webCapture: {
    description:
      "Capture une page web réelle : screenshot de l'URL, métadonnées OpenGraph, informations SEO et technologies détectées. À activer pour critiquer un design, auditer une landing page ou analyser le SEO d'un site.",
    icon: CameraIcon as any,
    id: "webCapture",
    label: "Capture d'écran Web",
  },
  webSearch: {
    description:
      "Recherche sur le Web en temps réel : actualités, documentation, prix, vérifications factuelles. À activer pour toute question portant sur des informations récentes ou vérifiables.",
    icon: GlobeIcon as any,
    id: "webSearch",
    label: "Recherche Web",
  },
  maiMusic: {
    description:
      "Recherche et recommande des musiques mAI, crée des playlists personnalisées et lance la lecture en direct dans le lecteur global mAI Music en parallèle du chat.",
    icon: MusicIcon as any,
    id: "maiMusic",
    label: "mAI Music",
  },
  unitFormatConverter: {
    description:
      "Convertit avec exactitude unités physiques/données, formats structurés (JSON ↔ CSV), encodages Base64/URL et couleurs HEX/RGB/HSL.",
    icon: ScaleIcon as any,
    id: "unitFormatConverter",
    label: "Convertisseur d'unités & formats",
  },
  devToolbox: {
    description:
      "Boîte à outils développeur déterministe : testeur Regex anti-ReDoS, explicateur CRON avec prochaines exécutions, diff ligne par ligne et inspecteur JWT.",
    icon: WrenchIcon as any,
    id: "devToolbox",
    label: "Boîte à outils Dev",
  },
  dataTableAnalyzer: {
    description:
      "Analyse des données structurées JSON ou CSV : profil statistique par colonne (min, max, moyenne, médiane, uniques), filtrage, tri et agrégations group-by.",
    icon: BarChart3Icon as any,
    id: "dataTableAnalyzer",
    label: "Analyse de tableaux JSON/CSV",
  },
  markdownToolbox: {
    description:
      "Extraction et transformation Markdown : sommaire (outline), liens/images, conversion tableaux Markdown ↔ JSON, blocs de code et nettoyage vers texte brut.",
    icon: FileTextIcon as any,
    id: "markdownToolbox",
    label: "Boîte à outils Markdown",
  },
  httpNetworkToolbox: {
    description:
      "Boîte à outils réseau & HTTP hors ligne : parsing/construction d'URL, explication des codes statut HTTP, calcul IPv4/CIDR et conversion cURL ↔ fetch.",
    icon: GlobeIcon as any,
    id: "httpNetworkToolbox",
    label: "Outils HTTP & réseau",
  },
  schemaFormatToolbox: {
    description:
      "Validation JSON Schema (anti-ReDoS), inférence d'interfaces TypeScript depuis un échantillon JSON et conversions JSON ↔ YAML ↔ TOML.",
    icon: FileJsonIcon as any,
    id: "schemaFormatToolbox",
    label: "Schémas & formats (YAML/TOML/TS)",
  },
  designColorTools: {
    description:
      "Accessibilité & design couleur : ratio de contraste WCAG 2.1 (AA/AAA + teinte accessible), harmonies chromatiques et échelles 50→950 en variables CSS.",
    icon: SparklesIcon as any,
    id: "designColorTools",
    label: "Couleurs & contraste WCAG",
  },
  financeCalculator: {
    description:
      "Calculatrice financière exacte : TVA (HT ↔ TTC), marges et taux de marque, intérêts composés, amortissement de prêt et répartition budgétaire.",
    icon: CoinsIcon as any,
    id: "financeCalculator",
    label: "Calculatrice financière",
  },
};

// Les outils sont activés uniquement par une action explicite de l'utilisateur.
// Le bouton d'analyse des statistiques transmet son outil avec le brouillon.
export const DEFAULT_ENABLED_TOOLS: ToolId[] = [];
