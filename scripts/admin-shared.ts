import type * as readline from "node:readline/promises";
import { neon } from "@neondatabase/serverless";
import { renderQuotaResetEmailHtml } from "../lib/email/templates";
import { loadLocalEnv } from "./cli-env";

loadLocalEnv();

type NeonClient = ReturnType<typeof neon<false, false>>;

let cachedClient: NeonClient | null = null;

export function getAdminSql(): NeonClient {
  if (cachedClient) {
    return cachedClient;
  }
  const dbUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!dbUrl) {
    throw new Error(
      "DATABASE_URL (ou POSTGRES_URL) est introuvable dans votre environnement ou vos fichiers .env."
    );
  }
  cachedClient = neon<false, false>(dbUrl);
  return cachedClient;
}

const sqlCallable = ((strings: TemplateStringsArray, ...values: unknown[]) =>
  getAdminSql()(strings, ...values)) as unknown as NeonClient;

export const sql: NeonClient = new Proxy(sqlCallable, {
  get(_target, prop, receiver) {
    const client = getAdminSql();
    const value = Reflect.get(client, prop, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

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
  return renderQuotaResetEmailHtml({
    badgeLabel,
    messageText,
    title,
    username,
  });
}

// ─────────────────────────────────────────────
// 1. RÉINITIALISATION DES USAGES API
// ─────────────────────────────────────────────
