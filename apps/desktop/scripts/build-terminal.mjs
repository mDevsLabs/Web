// Le renderer et les styles sont locaux et empaquetés, sans CDN.
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { build } from "esbuild";
import { buildDesktopHtmlIcons, renderIconsInHtml } from "./icons.mjs";
const require = createRequire(import.meta.url);
const uiFontsDir = (file) => {
  const distPath = path.resolve(import.meta.dirname, `../../../packages/ui/dist/fonts/${file}`);
  const srcPath = path.resolve(import.meta.dirname, `../../../packages/ui/src/fonts/${file}`);
  return existsSync(distPath) ? distPath : srcPath;
};
const bundledFontFiles = [
  "inter-variable.woff2",
  "jetbrains-mono-latin-wght-normal.woff2",
  "jetbrains-mono-latin-ext-wght-normal.woff2",
];
await mkdir("dist/terminal", { recursive: true });
await build({ entryPoints: ["src/terminal/renderer.ts"], outfile: "dist/terminal/terminal.js",
  bundle: true, platform: "browser", format: "iife", target: "chrome130", minify: true });
const desktopIcons = buildDesktopHtmlIcons();
await writeFile(
  "dist/terminal/index.html",
  renderIconsInHtml(
    await readFile("src/terminal/index.html", "utf8"),
    desktopIcons
  ),
  "utf8"
);
for (const fontFile of bundledFontFiles) {
  await copyFile(uiFontsDir(fontFile), `dist/terminal/${fontFile}`);
}
const xtermCss = require.resolve("@xterm/xterm/css/xterm.css");
await writeFile("dist/terminal/terminal.css",
  await readFile(xtermCss, "utf8") + "\n" + await readFile("src/terminal/style.css", "utf8"));
await mkdir("dist/about", { recursive: true });
await writeFile(
  "dist/about/index.html",
  renderIconsInHtml(
    await readFile("src/about/index.html", "utf8"),
    desktopIcons
  ),
  "utf8"
);
await copyFile("src/about/logo.png", "dist/about/logo.png");
for (const fontFile of bundledFontFiles) {
  await copyFile(uiFontsDir(fontFile), `dist/about/${fontFile}`);
}
