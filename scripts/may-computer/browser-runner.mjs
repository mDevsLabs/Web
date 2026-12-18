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

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("/opt/may-browser/node_modules/playwright-core");

function isBlockedHostname(hostname) {
  const lower = String(hostname || "").toLowerCase();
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
  if (
    /^127\./.test(lower) ||
    /^10\./.test(lower) ||
    /^192\.168\./.test(lower) ||
    /^169\.254\./.test(lower) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(lower) ||
    /^0\./.test(lower) ||
    lower === "::1" ||
    lower.startsWith("fe80:") ||
    lower.startsWith("fc") ||
    lower.startsWith("fd")
  ) {
    return true;
  }
  return false;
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
    });

    const page = context.pages()[0] || (await context.newPage());
    await page.route("**/*", (route) => {
      try {
        const reqUrl = new URL(route.request().url());
        if (
          (reqUrl.protocol !== "http:" && reqUrl.protocol !== "https:") ||
          isBlockedHostname(reqUrl.hostname)
        ) {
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
      const fs = await import("node:fs");
      const bytes = fs.readFileSync(targetTmp);
      const outPath = String(input.tempOutPath || "/tmp/may-dl.bin");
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
    console.log(
      JSON.stringify({
        authFormDetected: signals.authFormDetected,
        captchaDetected: signals.captchaDetected,
        finalUrl: page.url(),
        links: snapshot.links,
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
  console.log(
    JSON.stringify({
      error:
        err instanceof Error ? err.message.slice(0, 200) : "Erreur navigateur",
      ok: false,
    })
  );
  process.exit(0);
});
