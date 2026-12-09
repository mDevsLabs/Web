// Le renderer et les styles sont locaux et empaquetés, sans CDN.
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { build } from "esbuild";
const require = createRequire(import.meta.url);
const distInterFont = path.resolve(import.meta.dirname, "../../../packages/ui/dist/fonts/inter-variable.woff2");
const srcInterFont = path.resolve(import.meta.dirname, "../../../packages/ui/src/fonts/inter-variable.woff2");
const interFontPath = existsSync(distInterFont) ? distInterFont : srcInterFont;
await mkdir("dist/terminal", { recursive: true });
await build({ entryPoints: ["src/terminal/renderer.ts"], outfile: "dist/terminal/terminal.js",
  bundle: true, platform: "browser", format: "iife", target: "chrome130", minify: true });
await copyFile("src/terminal/index.html", "dist/terminal/index.html");
await copyFile(interFontPath, "dist/terminal/inter-variable.woff2");
const xtermCss = require.resolve("@xterm/xterm/css/xterm.css");
await writeFile("dist/terminal/terminal.css",
  await readFile(xtermCss, "utf8") + "\n" + await readFile("src/terminal/style.css", "utf8"));
await mkdir("dist/about", { recursive: true });
await copyFile("src/about/index.html", "dist/about/index.html");
await copyFile("src/about/logo.png", "dist/about/logo.png");
await copyFile(interFontPath, "dist/about/inter-variable.woff2");
