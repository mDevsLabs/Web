import { registerIcons, type RegisteredIconName } from "@mdevs/mai-ui/icons/registry"
import alertSvg from "@mdevs/icons/svg/misc/alert-circle?raw"
import checkSvg from "@mdevs/icons/svg/interface/circle-check?raw"
import downloadSvg from "@mdevs/icons/svg/misc/download?raw"
import infoSvg from "@mdevs/icons/svg/misc/info?raw"
import refreshSvg from "@mdevs/icons/svg/arrows/rotate-cw?raw"
import terminalSvg from "@mdevs/icons/svg/development/terminal?raw"

/** Noms enregistrés dans `@mdevs/mai-ui` pour les icônes spécifiques Desktop. */
export const DESKTOP_ICONS = {
  terminal: "desktop:terminal",
  download: "desktop:download",
  refresh: "desktop:refresh",
  info: "desktop:info",
  check: "desktop:check",
  alert: "desktop:alert",
} as const satisfies Record<string, RegisteredIconName>

/** Sources SVG brutes issues de `@mdevs/icons` pour le renderer mAI Code Desktop. */
export const DESKTOP_ICON_SOURCES = {
  [DESKTOP_ICONS.terminal]: terminalSvg,
  [DESKTOP_ICONS.download]: downloadSvg,
  [DESKTOP_ICONS.refresh]: refreshSvg,
  [DESKTOP_ICONS.info]: infoSvg,
  [DESKTOP_ICONS.check]: checkSvg,
  [DESKTOP_ICONS.alert]: alertSvg,
} as const satisfies Record<RegisteredIconName, string>

/**
 * Enregistre les icônes `@mdevs/icons` propres à l'hôte Electron dans le
 * registre `@mdevs/mai-ui` et retourne la fonction de nettoyage.
 */
export function registerDesktopIcons(): () => void {
  return registerIcons(DESKTOP_ICON_SOURCES)
}
