import type * as readline from "node:readline/promises";
import { neon } from "@neondatabase/serverless";
import { loadLocalEnv } from "./cli-env.ts";

loadLocalEnv();

const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) {
  console.error(
    "❌ Erreur : DATABASE_URL est introuvable dans votre environnement ou vos fichiers .env."
  );
  process.exit(1);
}

export const sql = neon<false, false>(dbUrl);

export const c = {
  bgBlue: "\x1b[44m",
  bgDark: "\x1b[48;5;236m",
  bgGreen: "\x1b[42m",
  bgPurple: "\x1b[48;5;55m",
  bold: "\x1b[1m",
  brightCyan: "\x1b[96m",
  brightGreen: "\x1b[92m",
  brightMagenta: "\x1b[95m",
  brightRed: "\x1b[91m",
  brightWhite: "\x1b[97m",
  brightYellow: "\x1b[93m",
  cyan: "\x1b[36m",
  dim: "\x1b[2m",
  green: "\x1b[32m",
  italic: "\x1b[3m",
  magenta: "\x1b[35m",
  red: "\x1b[31m",
  reset: "\x1b[0m",
  underline: "\x1b[4m",
  white: "\x1b[37m",
  yellow: "\x1b[33m",
};

// ─────────────────────────────────────────────
// Utilitaires de navigation, raccourcis et affichage
// ─────────────────────────────────────────────
export function isBackOrCancel(val: string): boolean {
  const v = val.trim().toLowerCase();
  return (
    v === "0" ||
    v === "r" ||
    v === "b" ||
    v === "back" ||
    v === "retour" ||
    v === "q" ||
    v === "quit" ||
    v === "exit" ||
    v === "annuler" ||
    v === "cancel"
  );
}

export function isYes(val: string): boolean {
  const v = val.trim().toLowerCase();
  return (
    v === "o" ||
    v === "oui" ||
    v === "y" ||
    v === "yes" ||
    v === "1" ||
    v === "true"
  );
}

export async function waitEnter(
  rl: readline.Interface,
  message = "Appuyez sur Entrée pour continuer..."
): Promise<void> {
  await rl.question(`\n${c.dim}⌨️  ${message}${c.reset}`);
}

export function badgeTier(tier?: string | null): string {
  const t = (tier || "Free").trim().toLowerCase();
  if (t === "max") return `${c.brightMagenta}👑 Max${c.reset}`;
  if (t === "pro") return `${c.brightCyan}💎 Pro${c.reset}`;
  if (t === "plus") return `${c.brightYellow}⭐ Plus${c.reset}`;
  return `${c.dim}🌱 Free${c.reset}`;
}

export function badgeStatus(active: boolean): string {
  return active
    ? `${c.brightGreen}🟢 Actif${c.reset}`
    : `${c.brightRed}🔴 Inactif${c.reset}`;
}

export function badgeBlocked(blocked: boolean): string {
  return blocked
    ? `${c.brightRed}⛔ Bloqué${c.reset}`
    : `${c.brightGreen}🟢 Actif${c.reset}`;
}

// ─────────────────────────────────────────────
// Template d'E-mail de Réinitialisation de Quotas
// ─────────────────────────────────────────────
export function buildQuotaEmailHtml(
  title: string,
  username: string,
  messageText: string,
  badgeLabel: string
) {
  return `
    <!DOCTYPE html>
    <html lang="fr">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>${title}</title>
    </head>
    <body style="margin:0; padding:0; background-color:#080c14; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color:#f1f5f9;">
      <div style="max-width:560px; margin:40px auto; background:#0f172a; border:1px solid #1e293b; border-radius:24px; overflow:hidden; box-shadow:0 25px 50px -12px rgba(0,0,0,0.85);">

        <!-- Header & Logo -->
        <div style="background:linear-gradient(135deg, #1e1b4b 0%, #31104b 50%, #0f172a 100%); padding:36px 24px 28px 24px; text-align:center; border-bottom:1px solid #2e1065;">
          <img src="https://upload.fs.fr/azq3C6GLea.png" alt="mAI Logo" style="height:44px; width:auto; max-width:180px; object-fit:contain; display:inline-block;" />
          <h1 style="color:#ffffff; font-size:20px; font-weight:800; margin:16px 0 0 0; letter-spacing:-0.5px;">${title}</h1>
        </div>

        <!-- Body Content -->
        <div style="padding:32px 28px; line-height:1.7; font-size:15px; color:#cbd5e1;">
          <p style="margin-top:0; font-size:16px; font-weight:600; color:#ffffff;">Bonjour <strong>${username}</strong>,</p>
          <p>${messageText}</p>

          <div style="background:linear-gradient(180deg, #131d31 0%, #0c1322 100%); border:1px solid #334155; border-radius:16px; padding:22px; text-align:center; margin:26px 0;">
            <span style="display:inline-block; background:rgba(168,85,247,0.15); color:#c084fc; border:1px solid rgba(168,85,247,0.35); font-weight:800; font-size:13px; padding:6px 18px; border-radius:100px; text-transform:uppercase; letter-spacing:0.5px;">
              ${badgeLabel}
            </span>
            <p style="font-size:13px; color:#94a3b8; margin:12px 0 0 0;">L'intégralité de vos crédits, tokens et clés d'API sont à nouveau disponibles.</p>
          </div>

          <p style="font-size:12px; color:#64748b; margin-top:24px;">Cet e-mail automatique vous est adressé car les notifications de gestion de quotas sont activées sur votre profil mAI.</p>
        </div>

        <!-- Footer -->
        <div style="background-color:#070a12; padding:20px 24px; text-align:center; border-top:1px solid #1e293b; font-size:12px; color:#64748b;">
          <p style="margin:0 0 4px 0; font-weight:600; color:#94a3b8;">© 2026 mAI — Plateforme d'IA &amp; APIs Souveraines</p>
          <p style="margin:0; font-size:11px;">Données sécurisées dans l'UE • Priorité Zero Data Retention (ZDR)</p>
        </div>

      </div>
    </body>
    </html>
  `;
}

// ─────────────────────────────────────────────
// 1. RÉINITIALISATION DES USAGES API
// ─────────────────────────────────────────────
