// Phrases injectées dans le prompt système pour chaque outil sélectionnable.
// Module sans React : le schéma envoyé au modèle (`tool.description`) et le
// prompt doivent pouvoir citer les mêmes faits sans tirer les icônes de
// `config.ts`. Le typage `Record<ChatToolId, string>` refuse un identifiant
// du catalogue sans phrase — une phrase manquante ne doit plus être remplacée
// par « Outil disponible pour cet échange ».

import { type ChatToolId, TOOL_IDS } from "./ids";

export const TOOL_SYSTEM_HINTS = {
  askUser:
    "askUser (pose de 1 à 10 questions précises et structurées à l'utilisateur avec choix uniques/multiples et option champ libre lorsqu'une demande est incomplète, nécessite des éclaircissements, ou des préférences avant de poursuivre)",
  audioGenerate:
    "audioGenerate (synthèse vocale : transforme un texte en voix. Exécuter immédiatement avec la voix par défaut configurée sans demander le choix de la voix)",
  audioPodcast:
    "audioPodcast (crée un podcast-débat entre un animateur et une experte : écrire le dialogue en segments vivants de 2 à 4 phrases, accroche à conclusion, puis les synthétiser avec 2 voix distinctes — ne jamais demander de choix de voix)",
  calculator:
    "calculator (calculs exacts : arithmétique, pourcentages — X % de Y, ajout d'un pourcentage, variation entre deux valeurs —, trigonométrie, logarithmes, conversions d'unités — longueur, masse, température, temps, volume, données, énergie, pression, vitesse, surface, angle. Ne jamais calculer un pourcentage de tête)",
  calendarReminder:
    "calendarReminder (détecte une date/échéance/réunion dans la conversation et génère un événement téléchargeable .ics + liens Google Calendar/Outlook — demander la zone horaire en cas d'ambiguïté)",
  codeExecution:
    "codeExecution (exécute du Python/JS dans le navigateur : tester un algorithme, traiter des données, vérifier un résultat)",
  createDocument:
    "createDocument (crée un artefact texte/code/sheet/html : tout contenu long ou structuré que l'utilisateur pourra ouvrir et éditer)",
  cryptoTools:
    "cryptoTools (boîte à outils dev : hash SHA-256/384/512, bcrypt hash/compare, décodage et vérification de JWT, génération de secrets aléatoires, test de regex détaillé, formatage SQL multi-dialectes)",
  currencyConverter:
    "currencyConverter (conversion de devises EUR, USD, GBP, JPY, CHF, etc. et cryptos BTC, ETH, SOL en temps réel avec taux de change)",
  dateTime:
    "dateTime (date/heure actuelle, conversions entre fuseaux horaires, différences entre dates, calcul de la date de Pâques, formatage)",
  documentParser:
    "documentParser (analyse avancée d'un document joint PDF/DOCX/CSV : extraction du texte par pages/chapitres, détection des titres, extraction des tableaux encadrés comme données non fiables — retirer les balises [DONNÉE NON FIABLE] avant de les transmettre via createDocument kind='sheet')",
  editDocument:
    "editDocument (modification ciblée d'un artefact existant : à privilégier pour de petits changements)",
  generateChart:
    "generateChart (crée des graphiques SVG vectoriels de type barres, camembert ou anneau à partir de séries de données)",
  generateDiagram:
    "generateDiagram (génère un diagramme visuel interactif en Mermaid ou PlantUML : architecture, séquence, flowchart, mindmap, gantt, timeline — code propre sans balises ```)",
  getAccountProfile:
    "getAccountProfile (consulte le profil sûr du compte : pseudo, présence d'un avatar, forfait, téléphone masqué — aucun secret ni mot de passe)",
  getAccountUsage:
    "getAccountUsage (affiche le forfait Free/Plus/Pro/Max, les tokens IA consommés/limite, les images du jour, la synthèse vocale et le stockage cloud sous forme de carte — commente ensuite brièvement les points notables : taux supérieur à 80 %, quota épuisé, réinitialisation proche)",
  getConversationsByDate:
    "getConversationsByDate (compte précisément les conversations créées sur une date AAAA-MM-JJ ou une plage, avec détail par mode Chat/Agent/Plan/May et titres récents)",
  getUsageStats:
    "getUsageStats (analyse l'historique de consommation : tokens dans le temps pour texte et audio, nombre d'images générées, conversations créées par mode Chat/Agent, classement des modèles — les images et l'audio ne sont PAS en tokens et ne doivent pas être comparés au texte ; signale tout avertissement renvoyé)",
  fetchRss:
    "fetchRss (lit les derniers articles d'un flux RSS ou Atom public protégé contre SSRF)",
  listAgents:
    "listAgents (liste les modèles d'agents / bots personnalisés de l'utilisateur)",
  listNotifications:
    "listNotifications (consulte les dernières notifications mAI et Vibe de l'utilisateur)",
  listPlanning:
    "listPlanning (liste les envois et tâches récurrentes mAI Planification)",
  listSearchAlerts:
    "listSearchAlerts (liste les alertes de veille actives mAI Search)",
  listSkills: "listSkills (liste les Skills configurés dans l'espace mAI)",
  managePlanning:
    "managePlanning (crée ou supprime un envoi planifié — exige toujours une approbation explicite)",
  manageSearchAlerts:
    "manageSearchAlerts (crée, met en pause ou supprime une veille mAI Search — exige toujours une approbation explicite)",
  quizzlyCreateQuiz:
    "quizzlyCreateQuiz (crée un quiz personnalisé dans Quizzly — exige toujours une approbation explicite)",
  quizzlyProfile:
    "quizzlyProfile (consulte niveau, XP, série, cœurs, gemmes, ligue et matières Quizzly)",
  quizzlyQuests:
    "quizzlyQuests (consulte les quêtes Quizzly quotidiennes et hebdomadaires et leur progression)",
  quizzlyStats:
    "quizzlyStats (analyse la progression Quizzly par matière, taux de réussite, succès et révisions SRS)",
  searchWorkspace:
    "searchWorkspace (recherche en lecture seule dans les conversations, documents/Pages et projets mAI)",
  textStats:
    "textStats (calcule des statistiques précises sur un texte : mots, caractères, lignes, phrases, temps de lecture)",
  vibeAnalytics:
    "vibeAnalytics (analyse audience, meilleurs horaires, comparaison de périodes, formats, hashtags et performances de posts Vibe)",
  vibeCreatePost:
    "vibeCreatePost (publie un post sur Vibe — exige toujours une approbation explicite)",
  vibeInteract:
    "vibeInteract (like, favori, suivi ou suppression de post sur Vibe — exige toujours une approbation explicite)",
  vibeSearch:
    "vibeSearch (recherche des publications ou consulte les tendances hashtags sur Vibe)",
  vibeSendMessage:
    "vibeSendMessage (envoie un message privé sur Vibe — exige toujours une approbation explicite)",
  vibeStats:
    "vibeStats (consulte le profil, les compteurs sociaux et les notifications Vibe)",
  getWeather:
    "getWeather (météo actuelle et prévisions 1 à 7 jours, celsius/fahrenheit, par ville ou coordonnées)",
  imageGenerate:
    "imageGenerate (génère une image à partir d'une description via mAI Studio)",
  memory:
    "memory (mémoire personnalisée — retenir, oublier, lister ou retrouver des informations durables sur l'utilisateur)",
  note: "note (crée une note formatée et téléchargeable : markdown, texte, JSON, CSV, HTML, code)",
  qrCodeGenerator:
    "qrCodeGenerator (génère un QR code vectoriel SVG/PNG scannable pour un lien, texte, contact ou Wi-Fi)",
  readUrl:
    "readUrl (extrait et lit le texte propre et structuré d'une page Web ou d'une documentation en ligne via son URL. À enchaîner après webSearch pour lire la page retenue avant de répondre)",
  searchArxiv:
    "searchArxiv (recherche de prépublications scientifiques arXiv : titre, auteurs, catégories, date, résumé, abstract et PDF. Source primaire non relue par les pairs : le dire explicitement, ne pas la présenter comme un consensus)",
  searchGithub:
    "searchGithub (recherche publique GitHub : dépôts, issues, pull requests. Aucun jeton, aucun dépôt privé. Pour le compte connecté ou une écriture, utiliser le plugin GitHub)",
  requestSuggestions:
    "requestSuggestions (propose des améliorations sur un artefact existant : structure, clarté, style)",
  updateAccountProfile:
    "updateAccountProfile (prépare la modification du nom d'utilisateur et/ou du téléphone via une carte de confirmation sécurisée : à n'appeler que sur demande explicite de l'utilisateur, ne demande JAMAIS le mot de passe, n'exécute rien toi-même et attends le résultat (submitted ou cancelled) renvoyé par la carte avant de confirmer ; les erreurs de validation restent affichées dans la carte)",
  updateDocument:
    "updateDocument (réécriture complète d'un artefact : pour une refonte ; préférer editDocument pour des ajustements)",
  updateProfilePicture:
    "updateProfilePicture (prépare le changement de la photo de profil via une carte de confirmation : source = image jointe à la conversation OU URL HTTPS fournie par l'utilisateur ; à n'appeler QUE sur demande explicite de changer la photo de profil, n'exécute rien toi-même et attends le résultat (submitted, cancelled ou failed) renvoyé par la carte avant de confirmer ; une confirmation ne vaut que pour l'image exacte affichée)",
  webCapture:
    "webCapture (capture d'écran réelle d'une URL + métadonnées OpenGraph/SEO et technologies détectées — pour critiquer un design, auditer une page ou montrer un site)",
  webSearch:
    "webSearch (recherche sur le Web en temps réel : actualités, documentation, faits vérifiables — citer les sources retournées. Quand l'extrait ne suffit pas, appeler readUrl sur l'URL retenue avant de répondre)",
  maiMusic:
    "maiMusic (catalogue mAI Music : rechercher des pistes mAI, recommander un mix selon l'ambiance, lister ou créer une playlist, ou lancer la lecture dans le lecteur persistant en parallèle — aucune génération audio)",
  unitFormatConverter:
    "unitFormatConverter (conversions exactes d'unités physiques/données, JSON ↔ CSV, Base64/URL et couleurs HEX ↔ RGB ↔ HSL)",
  devToolbox:
    "devToolbox (testeur d'expressions régulières protégé anti-ReDoS, décodeur CRON avec prochaines exécutions UTC, diff de textes ligne par ligne et décodage d'en-tête/payload JWT)",
  dataTableAnalyzer:
    "dataTableAnalyzer (analyse statistique exacte de tableaux JSON/CSV : profil de colonnes, filtres, tris et agrégations group-by)",
  markdownToolbox:
    "markdownToolbox (sommaire/outline Markdown, extraction de liens/tableaux/blocs de code, génération de tableaux Markdown depuis JSON et nettoyage texte brut)",
  httpNetworkToolbox:
    "httpNetworkToolbox (analyse/construction d'URL, codes statut HTTP, sous-réseaux IPv4/CIDR et conversion cURL ↔ fetch hors ligne)",
  schemaFormatToolbox:
    "schemaFormatToolbox (validation JSON Schema anti-ReDoS, inférence d'interfaces TypeScript depuis JSON et conversions JSON ↔ YAML ↔ TOML)",
  designColorTools:
    "designColorTools (contraste WCAG 2.1 AA/AAA avec suggestion accessible, harmonies chromatiques et échelles 50→950 en variables CSS)",
  financeCalculator:
    "financeCalculator (calculs exacts de TVA HT/TTC, marges commerciales, intérêts composés, tableau d'amortissement de prêt et répartition budgétaire)",
} satisfies Record<ChatToolId, string>;

/** Hints natifs plus ceux d'un registre (plugins), indexables par n'importe quel id. */
export function mergeToolHints(
  extra: Readonly<Record<string, string>> = {}
): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const id of TOOL_IDS) {
    merged[id] = TOOL_SYSTEM_HINTS[id];
  }
  for (const [id, hint] of Object.entries(extra)) {
    const text = hint.trim();
    if (text) {
      merged[id] = text;
    }
  }
  return merged;
}
