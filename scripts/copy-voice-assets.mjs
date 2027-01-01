import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Copie les actifs statiques (WASM, ONNX, worklet) nécessaires à
 * `@ricky0123/vad-web` et `onnxruntime-web` dans `public/voice/vad/`
 * afin d'éviter toute erreur SSR et toute dépendance CDN pour la détection vocale.
 */
const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, "..");
const outDir = join(rootDir, "public", "voice", "vad");
const require = createRequire(import.meta.url);

mkdirSync(outDir, { recursive: true });

let copiedCount = 0;

function copyIfExists(src, destName) {
  if (!existsSync(src)) return false;
  copyFileSync(src, join(outDir, destName));
  copiedCount += 1;
  return true;
}

// 1. Modèle Silero VAD réellement chargé par défaut (DEFAULT_MODEL = "legacy") et worklet audio
const REQUIRED_VAD_FILES = new Set([
  "silero_vad_legacy.onnx",
  "vad.worklet.bundle.min.js",
]);
try {
  const vadEntry = require.resolve("@ricky0123/vad-web");
  const vadDist = dirname(vadEntry);
  for (const file of readdirSync(vadDist)) {
    if (REQUIRED_VAD_FILES.has(file)) {
      copyIfExists(join(vadDist, file), file);
    }
  }
} catch {
  console.warn("[copy-voice-assets] @ricky0123/vad-web introuvable.");
}

// 2. Binaires WASM d'onnxruntime-web (résolution compatible pnpm strict)
let ortDist = null;
try {
  const vadRequire = createRequire(require.resolve("@ricky0123/vad-web"));
  const ortEntry = vadRequire.resolve("onnxruntime-web");
  ortDist = dirname(ortEntry);
} catch {
  // Repli : recherche directe dans le store pnpm
  const pnpmDir = join(rootDir, "node_modules", ".pnpm");
  if (existsSync(pnpmDir)) {
    const candidates = readdirSync(pnpmDir)
      .filter((entry) => entry.startsWith("onnxruntime-web@"))
      .sort()
      .reverse();
    for (const candidate of candidates) {
      const dist = join(
        pnpmDir,
        candidate,
        "node_modules",
        "onnxruntime-web",
        "dist"
      );
      if (existsSync(dist)) {
        ortDist = dist;
        break;
      }
    }
  }
}

// Seule la variante standard (sans asyncify / jsep / jspi) est chargée par
// `@ricky0123/vad-web` ; ne pas copier les 75 Mo de variantes inutilisées.
const REQUIRED_ORT_FILES = new Set([
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.wasm",
]);
if (ortDist && existsSync(ortDist)) {
  for (const file of readdirSync(ortDist)) {
    if (REQUIRED_ORT_FILES.has(file)) {
      copyIfExists(join(ortDist, file), file);
    }
  }
} else {
  console.warn("[copy-voice-assets] onnxruntime-web introuvable.");
}

console.log(
  `[copy-voice-assets] ${copiedCount} fichier(s) statique(s) copié(s) dans public/voice/vad/`
);
