// La page hors-ligne est un document autonome : aucun bundle, aucune police
// distante. Elle est copiée telle quelle pour rester disponible même quand le
// réseau est coupé.
import { copyFile, mkdir } from "node:fs/promises";

await mkdir("dist/offline", { recursive: true });
await copyFile("src/offline/index.html", "dist/offline/index.html");
