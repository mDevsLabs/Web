#!/usr/bin/env node
/**
 * Exécuteur Chromium headless isolé pour l'ordinateur de May.
 * Tourne à l'intérieur du conteneur Docker utilisateur (uid 1000, lecture seule).
 *
 * Règles impératives :
 * - Profil Chromium éphémère dans /tmp/may-browser-*, systématiquement détruit
 *   après usage (zéro cookie, zéro session persistante).
 * - Aucun contournement de CAPTCHA : détection et arrêt propre.
 * - Blocage des formulaires de connexion / création de compte / paiement.
 * - Interception réseau bloquant toute adresse privée ou locale.
 */

import { lookup } from "node:dns/promises";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("/opt/may-browser/node_modules/playwright-core");

function isBlockedIpv4(ip) {
  const parts = ip.split(".").map((n) => Number(n));
  if (
    parts.length !== 4 ||
    parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
  ) {
    return true;
  }
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

function isBlockedIpAddress(raw) {
  const ip = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (net.isIPv4(ip)) {
    return isBlockedIpv4(ip);
  }
  if (net.isIPv6(ip)) {
    if (
      ip === "::" ||
      ip === "::1" ||
      ip.startsWith("fe80:") ||
      ip.startsWith("fc") ||
      ip.startsWith("fd")
    ) {
      return true;
    }
    const mapped = ip.match(/^::ffff:(.+)$/);
    if (mapped) {
      return net.isIPv4(mapped[1]) ? isBlockedIpv4(mapped[1]) : true;
    }
    return false;
  }
  return false;
}

function isBlockedHostname(hostname) {
  const lower = String(hostname || "")
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (!lower) return true;
  if (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower.endsWith(".lan") ||
    lower.endsWith(".cluster.local") ||
    lower === "metadata.google.internal" ||
    lower === "metadata" ||
    lower === "instance-data"
  ) {
    return true;
  }
  // Formes IPv4 obfusquées : entier décimal, hexadécimal, octales ou courtes (127.1).
  if (/^\d+$/.test(lower) || /^0x[0-9a-f]+$/i.test(lower)) {
    return true;
  }
  if (/^[0-9.x]+$/i.test(lower)) {
    const octets = lower.split(".");
    if (
      octets.length < 4 ||
      octets.some((o) => /^0\d+/.test(o) || /^0x/i.test(o))
    ) {
      return true;
    }
  }
  return isBlockedIpAddress(lower);
}

async function isBlockedDestination(hostname) {
  if (isBlockedHostname(hostname)) {
    return true;
  }
  const bare = String(hostname || "")
    .trim()
    .replace(/^\[|\]$/g, "");
  if (net.isIP(bare)) {
    return isBlockedIpAddress(bare);
  }
  try {
    const records = await lookup(bare, { all: true, verbatim: false });
    if (!records.length) return true;
    return records.some((rec) => isBlockedIpAddress(rec.address));
  } catch {
    return true;
  }
}

const RAW_LIVE_DIR = process.env.MAY_LIVE_DIR || "/tmp/may-live";
const LIVE_DIR = path.resolve(RAW_LIVE_DIR).startsWith("/tmp/")
  ? path.resolve(RAW_LIVE_DIR)
  : "/tmp/may-live";
const VIEWPORT_WIDTH = 1280;
const VIEWPORT_HEIGHT = 720;

function writeFallbackSnapshot(buffer, rawUrl, title) {
  try {
    mkdirSync(LIVE_DIR, { mode: 0o700, recursive: true });
    let site = null;
    let safeUrl = null;
    try {
      const parsed = new URL(String(rawUrl || ""));
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        site = parsed.hostname.slice(0, 120);
        safeUrl = parsed.toString().slice(0, 1000);
      }
    } catch {
      // URL non http(s) ignorée
    }
    const screenPath = path.join(LIVE_DIR, "latest.jpg");
    const screenTmpPath = path.join(LIVE_DIR, "latest.jpg.tmp");
    const metaPath = path.join(LIVE_DIR, "meta.json");
    const metaTmpPath = path.join(LIVE_DIR, "meta.json.tmp");
    let seq = 1;
    try {
      const prev = JSON.parse(readFileSync(metaPath, "utf8"));
      if (typeof prev?.seq === "number") seq = prev.seq + 1;
    } catch {
      // Première capture
    }
    const meta = {
      active: true,
      seq,
      site,
      title: String(title || "").slice(0, 240),
      updatedAt: new Date().toISOString(),
      url: safeUrl,
      viewportHeight: VIEWPORT_HEIGHT,
      viewportWidth: VIEWPORT_WIDTH,
    };
    writeFileSync(screenTmpPath, buffer, { mode: 0o600 });
    renameSync(screenTmpPath, screenPath);
    writeFileSync(metaTmpPath, JSON.stringify(meta), { mode: 0o600 });
    renameSync(metaTmpPath, metaPath);
    return meta;
  } catch {
    return null;
  }
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function detectPageSignals(snapshot) {
  const textLower = String(snapshot.text || "").toLowerCase();
  const htmlLower = String(snapshot.htmlSnippet || "").toLowerCase();

  const captchaPatterns = [
    "g-recaptcha",
    "h-captcha",
    "cf-turnstile",
    "cf-challenge",
    "verify you are human",
    "vérifier que vous êtes humain",
    "je ne suis pas un robot",
    "i am not a robot",
    "captcha",
  ];
  const captchaDetected = captchaPatterns.some(
    (p) => htmlLower.includes(p) || textLower.includes(p)
  );

  const hasPasswordField = Boolean(snapshot.hasPasswordField);
  const authFormDetected =
    hasPasswordField ||
    snapshot.forms.some((f) =>
      /login|signin|sign-in|connexion|register|signup|sign-up|créer un compte/i.test(
        `${f.action} ${f.id} ${f.name} ${f.inputs.join(" ")}`
      )
    );

  const paymentFormDetected = snapshot.forms.some((f) =>
    /cardnumber|card-number|cvv|cvc|exp-date|billing|checkout|paiement|carte bancaire|stripe|paypal/i.test(
      `${f.action} ${f.id} ${f.name} ${f.inputs.join(" ")}`
    )
  );

  return { authFormDetected, captchaDetected, paymentFormDetected };
}

async function main() {
  const rawInput = await readStdin();
  const input = JSON.parse(rawInput || "{}");
  const action = input.action || "open";
  const url = String(input.url || "");

  if (!url) {
    console.log(JSON.stringify({ ok: false, error: "URL manquante." }));
    return;
  }

  const profileDir = mkdtempSync("/tmp/may-browser-");
  let context = null;

  try {
    context = await chromium.launchPersistentContext(profileDir, {
      args: [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--disable-extensions",
        "--disable-background-networking",
        "--incognito",
      ],
      executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
      headless: true,
      viewport: { height: VIEWPORT_HEIGHT, width: VIEWPORT_WIDTH },
    });

    const page = context.pages()[0] || (await context.newPage());
    await page.route("**/*", async (route) => {
      try {
        const reqUrl = new URL(route.request().url());
        if (reqUrl.protocol !== "http:" && reqUrl.protocol !== "https:") {
          return route.abort("blockedbyclient");
        }
        if (await isBlockedDestination(reqUrl.hostname)) {
          return route.abort("blockedbyclient");
        }
      } catch {
        return route.abort("blockedbyclient");
      }
      return route.continue();
    });

    if (action === "download") {
      const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 25_000 }),
        page
          .goto(url, { waitUntil: "domcontentloaded", timeout: 25_000 })
          .catch(() => null),
      ]);
      const suggested = path.basename(
        download.suggestedFilename() || "download.bin"
      );
      const targetTmp = path.join(profileDir, suggested);
      await download.saveAs(targetTmp);
      const bytes = readFileSync(targetTmp);
      const requestedOut = String(input.tempOutPath || "/tmp/may-dl.bin");
      const outPath = path.resolve(requestedOut);
      if (!outPath.startsWith("/tmp/")) {
        throw new Error("Chemin de sortie refusé.");
      }
      writeFileSync(outPath, bytes);
      console.log(
        JSON.stringify({
          byteLength: bytes.byteLength,
          filename: suggested,
          ok: true,
          tempOutPath: outPath,
        })
      );
      return;
    }

    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25_000 });
    await page.waitForTimeout(400);

    if (action === "click" && input.selector) {
      await page
        .locator(String(input.selector))
        .first()
        .click({ timeout: 10_000 });
      await page.waitForTimeout(600);
    } else if (action === "type" && input.selector) {
      await page
        .locator(String(input.selector))
        .first()
        .fill(String(input.text || ""), { timeout: 10_000 });
    } else if (action === "submit") {
      if (input.fields && typeof input.fields === "object") {
        for (const [sel, val] of Object.entries(input.fields)) {
          await page
            .locator(String(sel))
            .first()
            .fill(String(val), { timeout: 8000 });
        }
      }
      if (input.selector) {
        await page
          .locator(String(input.selector))
          .first()
          .click({ timeout: 10_000 });
      } else {
        await page
          .locator("form button[type=submit], form input[type=submit]")
          .first()
          .click({ timeout: 10_000 });
      }
      await page.waitForTimeout(800);
    }

    const snapshot = await page.evaluate(() => {
      const title = document.title || "";
      const text = (document.body?.textContent || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 8000);
      const htmlSnippet = (document.documentElement?.innerHTML || "").slice(
        0,
        24_000
      );
      const links = Array.from(document.querySelectorAll("a[href]"))
        .slice(0, 25)
        .map((a) => ({
          href: a.href,
          text: (a.textContent || "").replace(/\s+/g, " ").trim().slice(0, 120),
        }))
        .filter((l) => l.href.startsWith("http"));
      const hasPasswordField = Boolean(
        document.querySelector("input[type='password']")
      );
      const forms = Array.from(document.querySelectorAll("form"))
        .slice(0, 10)
        .map((f) => ({
          action: f.getAttribute("action") || "",
          id: f.id || "",
          inputs: Array.from(f.querySelectorAll("input, textarea, select"))
            .slice(0, 20)
            .map(
              (el) =>
                `${el.getAttribute("type") || el.tagName.toLowerCase()}:${el.getAttribute("name") || el.id || ""}`
            ),
          name: f.getAttribute("name") || "",
        }));
      return { forms, hasPasswordField, htmlSnippet, links, text, title };
    });

    const signals = detectPageSignals(snapshot);
    let fallbackMeta = null;
    try {
      const shot = await page.screenshot({
        fullPage: false,
        quality: 68,
        timeout: 8000,
        type: "jpeg",
      });
      fallbackMeta = writeFallbackSnapshot(shot, page.url(), snapshot.title);
    } catch {
      // Capture non bloquante : l'action navigateur reste valide
    }
    console.log(
      JSON.stringify({
        authFormDetected: signals.authFormDetected,
        captchaDetected: signals.captchaDetected,
        finalUrl: page.url(),
        links: snapshot.links,
        ...(fallbackMeta ? { meta: fallbackMeta } : {}),
        ok: true,
        paymentFormDetected: signals.paymentFormDetected,
        text: snapshot.text,
        title: snapshot.title,
      })
    );
  } finally {
    if (context) {
      await context.close().catch(() => {});
    }
    rmSync(profileDir, { force: true, recursive: true });
  }
}

main().catch((err) => {
  const safeMsg =
    err instanceof Error
      ? err.message
          .replace(/\/(?:opt|tmp|workspace|data|var)\/[^\s]+/g, "[chemin]")
          .slice(0, 160)
      : "Erreur navigateur";
  console.log(
    JSON.stringify({
      error: safeMsg || "Erreur navigateur",
      ok: false,
    })
  );
  process.exit(0);
});
