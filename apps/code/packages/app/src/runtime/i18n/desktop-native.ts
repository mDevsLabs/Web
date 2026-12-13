import { flow, Option, Schema } from "effect"

export const DESKTOP_NATIVE_LOCALES = ["fr"] as const

export type DesktopNativeLocale = (typeof DESKTOP_NATIVE_LOCALES)[number]

export const DESKTOP_NATIVE_LABELS: Record<DesktopNativeLocale, string> = {
  fr: "Français",
}

export const DESKTOP_NATIVE_LOCALE_TAGS: Record<DesktopNativeLocale, string> = {
  fr: "fr",
}

export function detectDesktopNativeLocale(_languages: readonly string[]): DesktopNativeLocale {
  return "fr"
}

export const DESKTOP_NATIVE_FRENCH = {
  "desktop.microphoneUsage":
    "mAI Code utilise votre microphone pour les appels vocaux et autorise les sites web que vous acceptez dans le panneau navigateur à l’utiliser.",
  "desktop.cameraUsage":
    "mAI Code autorise les sites web que vous acceptez dans le panneau navigateur à utiliser votre caméra.",
  "desktop.documentsFolderUsage":
    "mAI Code utilise les fichiers de votre dossier Documents pour les projets que vous y ouvrez et les commandes que vous y exécutez.",
  "desktop.desktopFolderUsage":
    "mAI Code utilise les fichiers de votre Bureau pour les projets que vous y ouvrez et les commandes que vous y exécutez.",
  "desktop.downloadsFolderUsage":
    "mAI Code utilise les fichiers de votre dossier Téléchargements pour les projets que vous y ouvrez et les commandes que vous y exécutez.",
  "desktop.networkVolumesUsage":
    "mAI Code utilise les fichiers des volumes réseau pour les projets que vous y ouvrez et les commandes que vous y exécutez.",
  "desktop.removableVolumesUsage":
    "mAI Code utilise les fichiers des volumes amovibles pour les projets que vous y ouvrez et les commandes que vous y exécutez.",
  "desktop.menu.app": "mAI Code",
  "desktop.menu.file": "Fichier",
  "desktop.menu.edit": "Édition",
  "desktop.menu.view": "Affichage",
  "desktop.menu.go": "Aller à",
  "desktop.menu.window": "Fenêtre",
  "desktop.menu.help": "Aide",
  "desktop.menu.installCli": "Installer la CLI…",
  "desktop.menu.settings": "Paramètres",
  "desktop.menu.reloadWebview": "Recharger la vue web",
  "desktop.menu.restart": "Redémarrer",
  "desktop.menu.exportLogs": "Exporter les journaux…",
  "desktop.menu.newSession": "Nouvelle session",
  "desktop.menu.openProject": "Ouvrir un projet…",
  "desktop.menu.newWindow": "Nouvelle fenêtre",
  "desktop.menu.closeWindow": "Fermer la fenêtre",
  "desktop.menu.undo": "Annuler",
  "desktop.menu.redo": "Rétablir",
  "desktop.menu.cut": "Couper",
  "desktop.menu.copy": "Copier",
  "desktop.menu.paste": "Coller",
  "desktop.menu.delete": "Supprimer",
  "desktop.menu.selectAll": "Tout sélectionner",
  "desktop.menu.toggleSidebar": "Afficher ou masquer la barre latérale",
  "desktop.menu.toggleTerminal": "Afficher ou masquer le terminal",
  "desktop.menu.toggleFileTree": "Afficher ou masquer l’arborescence",
  "desktop.menu.reload": "Recharger",
  "desktop.menu.toggleDeveloperTools": "Afficher ou masquer les outils développeur",
  "desktop.menu.actualSize": "Taille réelle",
  "desktop.menu.zoomIn": "Zoom avant",
  "desktop.menu.zoomOut": "Zoom arrière",
  "desktop.menu.toggleFullScreen": "Plein écran",
  "desktop.menu.back": "Précédent",
  "desktop.menu.forward": "Suivant",
  "desktop.menu.previousSession": "Session précédente",
  "desktop.menu.nextSession": "Session suivante",
  "desktop.menu.previousProject": "Projet précédent",
  "desktop.menu.nextProject": "Projet suivant",
  "desktop.menu.minimize": "Réduire",
  "desktop.menu.maximize": "Agrandir",
  "desktop.menu.documentation": "Documentation mAI Code",
  "desktop.menu.supportForum": "Forum d’entraide",
  "desktop.menu.shareFeedback": "Envoyer un avis",
  "desktop.menu.reportBug": "Signaler un bug",
  "desktop.menu.ariaLabel": "Menu mAI Code",

  "desktop.cli.installed.title": "CLI installée",
  "desktop.cli.installed.message":
    "CLI installée dans {{path}}\n\nRedémarrez votre terminal pour utiliser la commande « mai ».",
  "desktop.cli.failed.title": "Échec de l’installation",
  "desktop.cli.failed.message": "Impossible d’installer la CLI : {{error}}",

  "desktop.recovery.action.relaunch": "Relancer",
  "desktop.recovery.action.exportLogs": "Exporter les journaux",
  "desktop.recovery.action.keepWaiting": "Continuer d’attendre",
  "desktop.recovery.action.quit": "Quitter",
  "desktop.recovery.loadFailed": "Échec du chargement de mAI Code",
  "desktop.recovery.terminated": "La fenêtre d’mAI Code s’est fermée de façon inattendue",
  "desktop.recovery.unresponsive": "mAI Code ne répond plus",
  "desktop.recovery.unresponsive.detail":
    "Vous pouvez relancer l’application, ouvrir les journaux ou continuer d’attendre.",
  "desktop.recovery.loadFailed.detail": "Fenêtre : {{window}}\nURL : {{url}}\nErreur : {{code}} {{description}}",
  "desktop.recovery.terminated.detail": "Fenêtre : {{window}}\nRaison : {{reason}}\nCode : {{code}}",
  "desktop.recovery.unknown": "<inconnu>",

  "desktop.dialog.chooseFolder": "Choisir un dossier",
  "desktop.dialog.chooseFile": "Choisir un fichier",
  "desktop.dialog.saveFile": "Enregistrer le fichier",
  "desktop.dialog.files": "Fichiers",
  "desktop.onboarding.defaultProject": "Projet par défaut",

  "desktop.picker.error.notSelected": "Aucun fichier n’a été sélectionné",
  "desktop.picker.error.sizeLimit": "Les pièces jointes sélectionnées dépassent la limite de {{limit}} Mo",

  "desktop.contextMenu.spellcheck": "Vérification orthographique",
  "desktop.contextMenu.spellcheckLanguages": "Langues de vérification orthographique",

  "desktop.backgroundNotice.message": "mAI Code continue de fonctionner en arrière-plan",
  "desktop.backgroundNotice.detail":
    "Vos sessions, terminaux et serveurs MCP restent actifs après la fermeture. Vous pouvez modifier cela à tout moment dans Paramètres > Général.",
  "desktop.backgroundNotice.quit": "Quitter",
  "desktop.backgroundNotice.openSettings": "Ouvrir les paramètres",
} as const

export type DesktopNativeKey = keyof typeof DESKTOP_NATIVE_FRENCH

export type DesktopNativeMessages = Record<DesktopNativeKey, string>

export type DesktopNativeBundle = { locale: DesktopNativeLocale; messages: DesktopNativeMessages }

// SAFETY: DESKTOP_NATIVE_FRENCH is a const literal, so its own keys are exactly DesktopNativeKey.
export const DESKTOP_NATIVE_KEYS = Object.keys(DESKTOP_NATIVE_FRENCH) as DesktopNativeKey[]

export const DESKTOP_NATIVE_MAX_PAYLOAD_BYTES = 64 * 1024

export function createDesktopNativeBundle(
  locale: DesktopNativeLocale,
  translate: (key: DesktopNativeKey) => string,
): DesktopNativeBundle {
  return {
    locale,
    // SAFETY: the entries map every DesktopNativeKey to a string, which is exactly DesktopNativeMessages.
    messages: Object.fromEntries(DESKTOP_NATIVE_KEYS.map((key) => [key, translate(key)])) as DesktopNativeMessages,
  }
}

const DesktopNativeBundleSchema = Schema.Struct({
  locale: Schema.Literals(DESKTOP_NATIVE_LOCALES),
  messages: Schema.Record(Schema.Literals(DESKTOP_NATIVE_KEYS), Schema.String),
}).check(
  Schema.makeFilter(
    (bundle) => new TextEncoder().encode(JSON.stringify(bundle)).byteLength <= DESKTOP_NATIVE_MAX_PAYLOAD_BYTES,
  ),
)

const decodeDesktopNativeBundle = Schema.decodeUnknownOption(DesktopNativeBundleSchema, { onExcessProperty: "error" })

/** Validates a bundle the renderer sent over IPC: a supported locale, exactly the native keys, and a bounded size. */
export const parseDesktopNativeBundle = flow(decodeDesktopNativeBundle, Option.getOrUndefined)

export function formatDesktopNativeMessage(message: string, params?: Record<string, string | number>) {
  if (!params) return message

  return message.replace(/\{\{([^{}]+)\}\}/g, (match, key: string) => {
    const value = params[key]

    return value === undefined ? match : String(value)
  })
}
