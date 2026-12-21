#!/usr/bin/env node
/**
 * Démon Chromium headless persistant par session pour l'ordinateur cloud de May.
 * Tourne à l'intérieur du conteneur Docker utilisateur (uid 1000, racine lecture seule).
 *
 * Garanties :
 * - Écoute uniquement sur la socket Unix privée `/tmp/may-live/daemon.sock` (mode 0600),
 *   aucun port TCP ouvert.
 * - Profil Chromium éphémère dans `/tmp/may-browser-live-*`, détruit à l'arrêt,
 *   au signal SIGTERM/SIGINT ou après 10 min d'inactivité.
 * - Interception réseau anti-SSRF permanente (adresses privées, locales, métadonnées
 *   cloud bloquées en mode IA comme en mode contrôle utilisateur).
 * - Capture JPEG bornée écrasée atomiquement dans `/tmp/may-live/latest.jpg` +
 *   métadonnées minimales dans `/tmp/may-live/meta.json` (aucun cookie, aucun HTML,
 *   aucune frappe clavier ni mot de passe).
 */

import { lookup } from "node:dns/promises";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("/opt/may-browser/node_modules/playwright-core");

const RAW_LIVE_DIR = process.env.MAY_LIVE_DIR || "/tmp/may-live";
const LIVE_DIR = path.resolve(RAW_LIVE_DIR).startsWith("/tmp/")
  ? path.resolve(RAW_LIVE_DIR)
  : "/tmp/may-live";
const SOCKET_PATH = path.join(LIVE_DIR, "daemon.sock");
const SCREEN_PATH = path.join(LIVE_DIR, "latest.jpg");
const SCREEN_TMP_PATH = path.join(LIVE_DIR, "latest.jpg.tmp");
const META_PATH = path.join(LIVE_DIR, "meta.json");
const META_TMP_PATH = path.join(LIVE_DIR, "meta.json.tmp");
const PID_PATH = path.join(LIVE_DIR, "daemon.pid");

const VIEWPORT_WIDTH = 1280;
const VIEWPORT_HEIGHT = 720;
const IDLE_TIMEOUT_MS = 5 * 60 * 1000;
const SNAPSHOT_MIN_INTERVAL_MS = 700;
const MAX_REQUEST_BYTES = 128 * 1024;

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
  if (net.isIPv4(ip)) return isBlockedIpv4(ip);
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
  if (isBlockedHostname(hostname)) return true;
  const bare = String(hostname || "")
    .trim()
    .replace(/^\[|\]$/g, "");
  if (net.isIP(bare)) return isBlockedIpAddress(bare);
  try {
    const records = await lookup(bare, { all: true, verbatim: false });
    if (!records.length) return true;
    return records.some((rec) => isBlockedIpAddress(rec.address));
  } catch {
    return true;
  }
}

function sanitizeSite(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ""));
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.hostname.slice(0, 120);
  } catch {
    return null;
  }
}

function sanitizeUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ""));
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    // Ne jamais écrire d'éventuels paramètres sensibles de requête excessifs.
    return parsed.toString().slice(0, 1000);
  } catch {
    return null;
  }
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
  const authFormDetected =
    Boolean(snapshot.hasPasswordField) ||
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

let profileDir = null;
let context = null;
let activePage = null;
let server = null;
let seq = 0;
let lastSnapshotAt = 0;
let lastMeta = null;
let idleTimer = null;
let shuttingDown = false;
let queue = Promise.resolve();

function resetIdleTimer() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    void shutdown("idle_timeout");
  }, IDLE_TIMEOUT_MS);
  idleTimer.unref?.();
}

async function attachGuards(page) {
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
}

async function ensurePage() {
  if (!context) {
    profileDir = mkdtempSync("/tmp/may-browser-live-");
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

    context.on("page", (popup) => {
      // Garde 1 seule page active pour rester sous le plafond RAM 768 Mo.
      if (activePage && activePage !== popup && !activePage.isClosed()) {
        void popup.close().catch(() => {});
      }
    });
  }

  if (!activePage || activePage.isClosed()) {
    activePage = context.pages()[0] || (await context.newPage());
    await activePage.setViewportSize({
      height: VIEWPORT_HEIGHT,
      width: VIEWPORT_WIDTH,
    });
    await attachGuards(activePage);
  }
  return activePage;
}

async function writeSnapshot(force = false) {
  if (!activePage || activePage.isClosed()) {
    return lastMeta;
  }
  const now = Date.now();
  if (!force && now - lastSnapshotAt < SNAPSHOT_MIN_INTERVAL_MS && lastMeta) {
    return lastMeta;
  }

  const buffer = await activePage.screenshot({
    fullPage: false,
    quality: 68,
    timeout: 8000,
    type: "jpeg",
  });
  const title = await activePage.title().catch(() => "");
  const rawUrl = activePage.url();
  const safeUrl = sanitizeUrl(rawUrl);
  const site = sanitizeSite(rawUrl);

  seq += 1;
  lastSnapshotAt = now;
  const meta = {
    active: true,
    seq,
    site,
    title: String(title || "").slice(0, 240),
    updatedAt: new Date(now).toISOString(),
    url: safeUrl,
    viewportHeight: VIEWPORT_HEIGHT,
    viewportWidth: VIEWPORT_WIDTH,
  };
  lastMeta = meta;

  writeFileSync(SCREEN_TMP_PATH, buffer, { mode: 0o600 });
  renameSync(SCREEN_TMP_PATH, SCREEN_PATH);
  writeFileSync(META_TMP_PATH, JSON.stringify(meta), { mode: 0o600 });
  renameSync(META_TMP_PATH, META_PATH);
  return meta;
}

async function extractAiPageSnapshot(page) {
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

  return {
    ...snapshot,
    signals: detectPageSignals(snapshot),
  };
}

async function handleAction(input) {
  resetIdleTimer();
  const action = String(input.action || "ping");
  const mode = input.mode === "user" ? "user" : "ai";

  if (action === "ping") {
    return {
      active: Boolean(activePage && !activePage.isClosed()),
      meta: lastMeta,
      ok: true,
      seq,
    };
  }

  if (action === "shutdown") {
    setImmediate(() => {
      void shutdown("rpc_shutdown");
    });
    return { ok: true, shuttingDown: true };
  }

  if (action === "snapshot") {
    if (!activePage || activePage.isClosed()) {
      return { hasScreen: false, meta: lastMeta, ok: true };
    }
    const meta = await writeSnapshot(Boolean(input.force));
    return { hasScreen: true, meta, ok: true };
  }

  const page = await ensurePage();

  if (action === "open") {
    const url = String(input.url || "");
    if (!url) return { error: "URL manquante.", ok: false };
    await page.goto(url, { timeout: 25_000, waitUntil: "domcontentloaded" });
    await page.waitForTimeout(350);
  } else if (action === "back") {
    await page
      .goBack({ timeout: 15_000, waitUntil: "domcontentloaded" })
      .catch(() => null);
    await page.waitForTimeout(250);
  } else if (action === "forward") {
    await page
      .goForward({ timeout: 15_000, waitUntil: "domcontentloaded" })
      .catch(() => null);
    await page.waitForTimeout(250);
  } else if (action === "reload") {
    await page
      .reload({ timeout: 20_000, waitUntil: "domcontentloaded" })
      .catch(() => null);
    await page.waitForTimeout(250);
  } else if (action === "clickAt") {
    const x = Math.max(0, Math.min(VIEWPORT_WIDTH, Number(input.x) || 0));
    const y = Math.max(0, Math.min(VIEWPORT_HEIGHT, Number(input.y) || 0));
    const button =
      input.button === "right" || input.button === "middle"
        ? input.button
        : "left";
    await page.mouse.click(x, y, { button });
    await page.waitForTimeout(300);
  } else if (action === "wheel") {
    const dx = Math.max(-2000, Math.min(2000, Number(input.deltaX) || 0));
    const dy = Math.max(-2000, Math.min(2000, Number(input.deltaY) || 0));
    await page.mouse.wheel(dx, dy);
    await page.waitForTimeout(200);
  } else if (action === "key") {
    const key = String(input.key || "");
    if (!key) return { error: "Touche manquante.", ok: false };
    await page.keyboard.press(key);
    await page.waitForTimeout(180);
  } else if (action === "typeText") {
    // Jamais journalisé ni retourné dans la réponse.
    const text = String(input.text || "").slice(0, 500);
    if (text.length > 0) {
      await page.keyboard.type(text, { delay: 12 });
      await page.waitForTimeout(180);
    }
  } else if (action === "click" && input.selector) {
    if (input.url && page.url() !== String(input.url)) {
      await page.goto(String(input.url), {
        timeout: 25_000,
        waitUntil: "domcontentloaded",
      });
      await page.waitForTimeout(300);
    }
    await page
      .locator(String(input.selector))
      .first()
      .click({ timeout: 10_000 });
    await page.waitForTimeout(500);
  } else if (action === "type" && input.selector) {
    if (input.url && page.url() !== String(input.url)) {
      await page.goto(String(input.url), {
        timeout: 25_000,
        waitUntil: "domcontentloaded",
      });
      await page.waitForTimeout(300);
    }
    await page
      .locator(String(input.selector))
      .first()
      .fill(String(input.text || ""), { timeout: 10_000 });
  } else if (action === "submit") {
    if (input.url && page.url() !== String(input.url)) {
      await page.goto(String(input.url), {
        timeout: 25_000,
        waitUntil: "domcontentloaded",
      });
      await page.waitForTimeout(300);
    }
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
    await page.waitForTimeout(700);
  } else {
    return { error: "Action navigateur inconnue.", ok: false };
  }

  const meta = await writeSnapshot(true).catch(() => lastMeta);

  if (mode === "user") {
    return {
      finalUrl: meta?.url ?? null,
      meta,
      ok: true,
      site: meta?.site ?? null,
      title: meta?.title ?? null,
    };
  }

  const extracted = await extractAiPageSnapshot(page);
  return {
    authFormDetected: extracted.signals.authFormDetected,
    captchaDetected: extracted.signals.captchaDetected,
    finalUrl: page.url(),
    links: extracted.links,
    meta,
    ok: true,
    paymentFormDetected: extracted.signals.paymentFormDetected,
    text: extracted.text,
    title: extracted.title,
  };
}

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  if (idleTimer) clearTimeout(idleTimer);
  try {
    server?.close();
  } catch {}
  try {
    if (context) {
      await context.close().catch(() => {});
      context = null;
      activePage = null;
    }
  } finally {
    if (profileDir) {
      rmSync(profileDir, { force: true, recursive: true });
      profileDir = null;
    }
    for (const file of [
      SOCKET_PATH,
      PID_PATH,
      SCREEN_TMP_PATH,
      META_TMP_PATH,
    ]) {
      try {
        if (existsSync(file)) unlinkSync(file);
      } catch {}
    }
    process.exit(0);
  }
}

function start() {
  mkdirSync(LIVE_DIR, { mode: 0o700, recursive: true });
  try {
    chmodSync(LIVE_DIR, 0o700);
  } catch {}
  if (existsSync(SOCKET_PATH)) {
    try {
      unlinkSync(SOCKET_PATH);
    } catch {}
  }

  writeFileSync(PID_PATH, String(process.pid), { mode: 0o600 });
  resetIdleTimer();

  server = net.createServer((socket) => {
    let raw = "";
    let handled = false;
    socket.on("data", (chunk) => {
      if (handled) return;
      raw += chunk.toString("utf8");
      if (raw.length > MAX_REQUEST_BYTES) {
        handled = true;
        socket.end(
          `${JSON.stringify({ error: "Requête trop volumineuse.", ok: false })}\n`
        );
        return;
      }
      const nl = raw.indexOf("\n");
      if (nl === -1) return;
      handled = true;
      const line = raw.slice(0, nl).trim();
      let payload;
      try {
        payload = JSON.parse(line || "{}");
      } catch {
        socket.end(
          `${JSON.stringify({ error: "Requête JSON invalide.", ok: false })}\n`
        );
        return;
      }

      queue = queue
        .then(() => handleAction(payload))
        .catch((err) => {
          const safeMsg =
            err instanceof Error
              ? err.message
                  .replace(
                    /\/(?:opt|tmp|workspace|data|var)\/[^\s]+/g,
                    "[chemin]"
                  )
                  .slice(0, 160)
              : "Erreur navigateur";
          return { error: safeMsg || "Erreur navigateur", ok: false };
        })
        .then((result) => {
          socket.end(`${JSON.stringify(result)}\n`);
        });
    });
    socket.on("error", () => {});
  });

  server.listen(SOCKET_PATH, () => {
    try {
      chmodSync(SOCKET_PATH, 0o600);
    } catch {}
  });

  process.on("SIGTERM", () => void shutdown());
  process.on("SIGINT", () => void shutdown());
}

start();
