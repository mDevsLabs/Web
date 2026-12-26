import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"

/**
 * Synchronise le logo officiel (`public/logo.png`) vers les paquets `ui` et `app`
 * de mAI Code et les applications annexes (site, desktop, coder).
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
const extraAppLogos = [
  resolve(repoRoot, "public/coder/logo.png"),
  resolve(repoRoot, "public/site/logo.png"),
  resolve(repoRoot, "apps/desktop/src/about/logo.png"),
  resolve(repoRoot, "apps/desktop/build/icon.png"),
]
const extraAppFavicons = [
  resolve(repoRoot, "public/site/favicon.ico"),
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
  name: "mAICLI",
  short_name: "mAICLI",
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
      "mAICLI",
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
writeSocialShare(resolve(uiImagesDir, "social-share-black.png"), "mAICLI")
writeSocialShare(resolve(uiImagesDir, "social-share-zen.png"), "Modèles mAI optimisés pour le code")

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
