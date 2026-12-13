// La page hors-ligne est un document autonome : aucun bundle, aucune police
// distante. Elle est copiée telle quelle pour rester disponible même quand le
// réseau est coupé.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { renderIconsInHtml } from "./icons.mjs";

await mkdir("dist/offline", { recursive: true });
const offlineHtml = renderIconsInHtml(
  await readFile("src/offline/index.html", "utf8")
);
await writeFile("dist/offline/index.html", offlineHtml, "utf8");
