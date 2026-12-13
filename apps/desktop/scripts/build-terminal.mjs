// Le renderer et les styles sont locaux et empaquetés, sans CDN.
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { build } from "esbuild";
import { buildDesktopHtmlIcons, renderIconsInHtml } from "./icons.mjs";
const require = createRequire(import.meta.url);
const distInterFont = path.resolve(import.meta.dirname, "../../../packages/ui/dist/fonts/inter-variable.woff2");
const srcInterFont = path.resolve(import.meta.dirname, "../../../packages/ui/src/fonts/inter-variable.woff2");
const interFontPath = existsSync(distInterFont) ? distInterFont : srcInterFont;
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
await copyFile(interFontPath, "dist/terminal/inter-variable.woff2");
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
await copyFile(interFontPath, "dist/about/inter-variable.woff2");
