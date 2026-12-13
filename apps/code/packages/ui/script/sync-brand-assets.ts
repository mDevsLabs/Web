import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"

/**
 * Synchronise le logo officiel (`public/logo.png`) vers les paquets `ui`, `app` et `desktop`
 * de mAI Code afin d'éviter toute divergence entre le site Web, l'application Web et Electron.
 */
const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, "../../../../..")
const sourceLogo = resolve(repoRoot, "public/logo.png")

const uiBrandLogo = resolve(repoRoot, "apps/code/packages/ui/src/assets/brand/logo.png")
const uiFaviconDir = resolve(repoRoot, "apps/code/packages/ui/src/assets/favicon")
const uiImagesDir = resolve(repoRoot, "apps/code/packages/ui/src/assets/images")
const appPublicLogo = resolve(repoRoot, "apps/code/packages/app/public/logo.png")
const appCustomProviderSvg = resolve(repoRoot, "apps/code/packages/app/src/providers/custom-managed-provider.svg")
const appManifestPath = resolve(repoRoot, "apps/code/packages/app/manifest.json")
const desktopIconsRoot = resolve(repoRoot, "apps/code/packages/desktop/icons")
const desktopResourcesIcons = resolve(repoRoot, "apps/code/packages/desktop/resources/icons")
const extraAppLogos = [
  resolve(repoRoot, "public/coder/logo.png"),
  resolve(repoRoot, "public/site/logo.png"),
  resolve(repoRoot, "apps/site/public/logo.png"),
  resolve(repoRoot, "apps/desktop/src/about/logo.png"),
  resolve(repoRoot, "apps/desktop/build/icon.png"),
]
const extraAppFavicons = [
  resolve(repoRoot, "public/site/favicon.ico"),
  resolve(repoRoot, "apps/site/public/favicon.ico"),
  resolve(repoRoot, "apps/desktop/build/icon.ico"),
]

function hasMagick(): boolean {
  try {
    execFileSync("magick", ["-version"], { stdio: "ignore" })
    return true
  } catch {
    return false
  }
}

const canResize = hasMagick()
const resizedCache = new Map<number, Buffer>()

function writeResizedPng(dest: string, size: number) {
  mkdirSync(dirname(dest), { recursive: true })
  if (canResize) {
    let buf = resizedCache.get(size)
    if (!buf) {
      execFileSync("magick", [sourceLogo, "-resize", `${size}x${size}`, dest], { stdio: "ignore" })
      buf = readFileSync(dest)
      resizedCache.set(size, buf)
      return
    }
    writeFileSync(dest, buf)
    return
  }
  copyFileSync(sourceLogo, dest)
}

const icoCache = { buf: null as Buffer | null }

function writeIco(dest: string) {
  mkdirSync(dirname(dest), { recursive: true })
  if (canResize) {
    if (!icoCache.buf) {
      execFileSync("magick", [sourceLogo, "-define", "icon:auto-resize=256,128,64,48,32,16", dest], {
        stdio: "ignore",
      })
      icoCache.buf = readFileSync(dest)
      return
    }
    writeFileSync(dest, icoCache.buf)
    return
  }
  copyFileSync(sourceLogo, dest)
}

mkdirSync(dirname(uiBrandLogo), { recursive: true })
copyFileSync(sourceLogo, uiBrandLogo)
copyFileSync(sourceLogo, appPublicLogo)

// Favicons & manifeste Web
writeResizedPng(resolve(uiFaviconDir, "favicon-96x96.png"), 96)
writeResizedPng(resolve(uiFaviconDir, "favicon-96x96-v3.png"), 96)
writeResizedPng(resolve(uiFaviconDir, "apple-touch-icon.png"), 180)
writeResizedPng(resolve(uiFaviconDir, "apple-touch-icon-v3.png"), 180)
writeResizedPng(resolve(uiFaviconDir, "web-app-manifest-192x192.png"), 192)
writeResizedPng(resolve(uiFaviconDir, "web-app-manifest-512x512.png"), 512)
writeIco(resolve(uiFaviconDir, "favicon.ico"))
writeIco(resolve(uiFaviconDir, "favicon-v3.ico"))

const svgTempPng = resolve(uiFaviconDir, ".tmp-logo-64.png")
writeResizedPng(svgTempPng, 64)
const svgDataUri = `data:image/png;base64,${readFileSync(svgTempPng).toString("base64")}`
execFileSync("rm", ["-f", svgTempPng], { stdio: "ignore" })

const logoSvg = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">',
  `  <image href="${svgDataUri}" width="64" height="64" preserveAspectRatio="xMidYMid meet" />`,
  "</svg>",
  "",
].join("\n")

writeFileSync(resolve(uiFaviconDir, "favicon.svg"), logoSvg)
writeFileSync(resolve(uiFaviconDir, "favicon-v3.svg"), logoSvg)
writeFileSync(appCustomProviderSvg, logoSvg)

const manifest = {
  name: "mAI Code",
  short_name: "mAI Code",
  id: "/",
  start_url: "/",
  scope: "/",
  icons: [
    { src: "/web-app-manifest-192x192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/web-app-manifest-512x512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/web-app-manifest-192x192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
    { src: "/web-app-manifest-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
  theme_color: "#080808",
  background_color: "#080808",
  display: "standalone",
}

writeFileSync(resolve(uiFaviconDir, "site.webmanifest"), `${JSON.stringify(manifest, null, 2)}\n`)
writeFileSync(appManifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

// Images Open Graph / partage social (1200x630)
function writeSocialShare(dest: string, subtitle: string) {
  mkdirSync(dirname(dest), { recursive: true })
  if (!canResize) {
    copyFileSync(sourceLogo, dest)
    return
  }
  execFileSync(
    "magick",
    [
      "-size",
      "1200x630",
      "xc:#0B0F17",
      "(",
      sourceLogo,
      "-resize",
      "180x180",
      ")",
      "-gravity",
      "North",
      "-geometry",
      "+0+115",
      "-composite",
      "-fill",
      "#F8FAFC",
      "-font",
      "Helvetica-Bold",
      "-pointsize",
      "74",
      "-gravity",
      "Center",
      "-annotate",
      "+0+70",
      "mAI Code",
      "-fill",
      "#94A3B8",
      "-font",
      "Helvetica",
      "-pointsize",
      "30",
      "-gravity",
      "Center",
      "-annotate",
      "+0+145",
      subtitle,
      dest,
    ],
    { stdio: "ignore" },
  )
}

writeSocialShare(resolve(uiImagesDir, "social-share.png"), "L'agent de développement IA souverain")
writeSocialShare(resolve(uiImagesDir, "social-share-black.png"), "mAI Code")
writeSocialShare(resolve(uiImagesDir, "social-share-zen.png"), "Modèles mAI optimisés pour le code")

// Icônes Electron par canal (prod, beta, dev)
const SQUARE_ICONS: Array<[string, number]> = [
  ["icon.png", 512],
  ["dock.png", 256],
  ["128x128@2x.png", 256],
  ["128x128.png", 128],
  ["64x64.png", 64],
  ["32x32.png", 32],
  ["Square30x30Logo.png", 30],
  ["Square44x44Logo.png", 44],
  ["StoreLogo.png", 50],
  ["Square71x71Logo.png", 71],
  ["Square89x89Logo.png", 89],
  ["Square107x107Logo.png", 107],
  ["Square142x142Logo.png", 142],
  ["Square150x150Logo.png", 150],
  ["Square284x284Logo.png", 284],
  ["Square310x310Logo.png", 310],
  ["ios/AppIcon-20x20@1x.png", 20],
  ["ios/AppIcon-20x20@2x-1.png", 40],
  ["ios/AppIcon-20x20@2x.png", 40],
  ["ios/AppIcon-20x20@3x.png", 60],
  ["ios/AppIcon-29x29@1x.png", 29],
  ["ios/AppIcon-29x29@2x-1.png", 58],
  ["ios/AppIcon-29x29@2x.png", 58],
  ["ios/AppIcon-29x29@3x.png", 87],
  ["ios/AppIcon-40x40@1x.png", 40],
  ["ios/AppIcon-40x40@2x-1.png", 80],
  ["ios/AppIcon-40x40@2x.png", 80],
  ["ios/AppIcon-40x40@3x.png", 120],
  ["ios/AppIcon-512@2x.png", 1024],
  ["ios/AppIcon-60x60@2x.png", 120],
  ["ios/AppIcon-60x60@3x.png", 180],
  ["ios/AppIcon-76x76@1x.png", 76],
  ["ios/AppIcon-76x76@2x.png", 152],
  ["ios/AppIcon-83.5x83.5@2x.png", 167],
  ["android/mipmap-mdpi/ic_launcher.png", 48],
  ["android/mipmap-mdpi/ic_launcher_foreground.png", 108],
  ["android/mipmap-mdpi/ic_launcher_round.png", 48],
  ["android/mipmap-hdpi/ic_launcher.png", 72],
  ["android/mipmap-hdpi/ic_launcher_foreground.png", 162],
  ["android/mipmap-hdpi/ic_launcher_round.png", 72],
  ["android/mipmap-xhdpi/ic_launcher.png", 96],
  ["android/mipmap-xhdpi/ic_launcher_foreground.png", 216],
  ["android/mipmap-xhdpi/ic_launcher_round.png", 96],
  ["android/mipmap-xxhdpi/ic_launcher.png", 144],
  ["android/mipmap-xxhdpi/ic_launcher_foreground.png", 324],
  ["android/mipmap-xxhdpi/ic_launcher_round.png", 144],
  ["android/mipmap-xxxhdpi/ic_launcher.png", 192],
  ["android/mipmap-xxxhdpi/ic_launcher_foreground.png", 432],
  ["android/mipmap-xxxhdpi/ic_launcher_round.png", 192],
]

for (const channel of ["prod", "beta", "dev"] as const) {
  const dir = resolve(desktopIconsRoot, channel)
  for (const [rel, size] of SQUARE_ICONS) {
    writeResizedPng(resolve(dir, rel), size)
  }
  mkdirSync(resolve(dir, "icon.icon/Assets"), { recursive: true })
  copyFileSync(sourceLogo, resolve(dir, "icon.icon/Assets/icon.png"))
  writeIco(resolve(dir, "icon.ico"))
}

// Garde resources/icons synchronisé avec prod
for (const [rel, size] of SQUARE_ICONS) {
  writeResizedPng(resolve(desktopResourcesIcons, rel), size)
}
mkdirSync(resolve(desktopResourcesIcons, "icon.icon/Assets"), { recursive: true })
copyFileSync(sourceLogo, resolve(desktopResourcesIcons, "icon.icon/Assets/icon.png"))
writeIco(resolve(desktopResourcesIcons, "icon.ico"))

// Synchronise public/logo.png vers les applications annexes (site, desktop, coder)
for (const dest of extraAppLogos) {
  mkdirSync(dirname(dest), { recursive: true })
  copyFileSync(sourceLogo, dest)
}
for (const dest of extraAppFavicons) {
  writeIco(dest)
}

console.log(
  `Synchronisation du logo mAI Code terminée (${canResize ? "avec redimensionnement magick" : "copie directe"}).`,
)
