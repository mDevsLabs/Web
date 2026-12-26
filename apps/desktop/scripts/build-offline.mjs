// La page hors-ligne est un document autonome : aucun bundle, aucune police
// distante. Elle est copiée telle quelle pour rester disponible même quand le
// réseau est coupé.
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { renderIconsInHtml } from "./icons.mjs";

const uiFontsDir = (file) => {
  const distPath = path.resolve(import.meta.dirname, `../../../packages/ui/dist/fonts/${file}`);
  const srcPath = path.resolve(import.meta.dirname, `../../../packages/ui/src/fonts/${file}`);
  return existsSync(distPath) ? distPath : srcPath;
};

await mkdir("dist/offline", { recursive: true });
const offlineHtml = renderIconsInHtml(
  await readFile("src/offline/index.html", "utf8")
);
await writeFile("dist/offline/index.html", offlineHtml, "utf8");
for (const fontFile of [
  "inter-variable.woff2",
  "jetbrains-mono-latin-wght-normal.woff2",
  "jetbrains-mono-latin-ext-wght-normal.woff2",
]) {
  await copyFile(uiFontsDir(fontFile), `dist/offline/${fontFile}`);
}
