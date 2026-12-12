import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

/**
 * ============================================================================
 * cron.ts — référence du contrat HTTP des ticks (val Val Town DÉSACTIVÉ)
 * ============================================================================
 *
 * STATUT : DÉSACTIVÉ — NE PAS ACTIVER EN PRODUCTION
 *
 * Ce val Val Town ne doit plus être déclenché périodiquement : des appels
 * réguliers réveillent le compute Neon (auto-suspend 5 min, 0,25 CU) même en
 * l'absence d'activité et consomment les CU-hours mensuelles.
 *
 * L'ordonnancement de production repose exclusivement sur :
 *   1. Upstash QStash en mode événementiel (`lib/cron/schedule.ts`, activé par
 *      `CRON_EVENT_DRIVEN=on`) lors de la création ou du réordonnancement de
 *      tâches (`/api/planning` et `/api/agent/schedules`) ;
 *   2. le déclenchement manuel à la demande via `scripts/cron/run-tick.mjs`
 *      (`node scripts/cron/run-tick.mjs [all|agent|planning|vibe|notifications|quizzly]`).
 *
 * Ce module est conservé uniquement comme documentation exécutable du contrat
 * HTTP des 5 routes cron et secours manuel ponctuel (`pnpm exec tsx cron.ts`).
 *
 * LES CINQ TICKS HÔTES
 *
 *   • /api/cron/agent         — scheduler Agent          POST  maxDuration 300 s
 *   • /api/cron/planning      — messages planifiés       POST  maxDuration 300 s
 *   • /api/cron/vibe          — publication Vibe & DM    GET   maxDuration  60 s
 *   • /api/cron/notifications — réplication notifications POST  maxDuration 120 s
 *   • /api/cron/quizzly       — clôture des ligues       POST  maxDuration  60 s
 *
 * INVARIANTS CONTRACTUELS DES APPELS MANUELS
 *
 *   1. EXÉCUTION PARALLÈLE BORNÉE : chaque route réserve atomiquement ses
 *      occurrences (bail transactionnel côté Agent, claim atomique côté
 *      planning, `FOR UPDATE SKIP LOCKED` côté Vibe) et le tick notifications
 *      est idempotent ; les cinq appels peuvent donc partir en parallèle.
 *   2. SECRET EN EN-TÊTE UNIQUEMENT : `Authorization: Bearer ${CRON_SECRET}`,
 *      jamais en paramètre de requête. Les routes échouent en fail-closed si
 *      `CRON_SECRET` manque.
 *   3. CIBLE NEXT EXPLICITE : `APP_URL` doit viser l'application Next.js (le
 *      précontrôle `verifierCible` refuse de partir si la cible répond en 404).
 *   4. AUCUN CRON PÉRIODIQUE : le planificateur GitHub Actions (`cron-master.yml`),
 *      Vercel `crons` et le val Val Town doivent rester supprimés/désactivés.
 */

/**
 * Référence historique conservée pour compatibilité d'export : NE PAS
 * enregistrer de déclencheur périodique avec cette séquence en production.
 */
export const CRON_HOTE_SEQUENCE = "*/5 * * * *";

interface CronTick {
  /**
   * Budget d'attente de l'appel. Toujours INFÉRIEUR au `maxDuration` de la
   * route : c'est le val qui doit conclure son tick, pas l'invocation serverless
   * qui doit être tuée en cours de route pour qu'on l'apprenne par un 504.
   */
  budgetMs: number;
  method: "GET" | "POST";
  path: string;
}

const TICKS: CronTick[] = [
  { budgetMs: 285_000, method: "POST", path: "/api/cron/agent" },
  { budgetMs: 290_000, method: "POST", path: "/api/cron/planning" },
  { budgetMs: 60_000, method: "GET", path: "/api/cron/vibe" },
  { budgetMs: 120_000, method: "POST", path: "/api/cron/notifications" },
  { budgetMs: 60_000, method: "POST", path: "/api/cron/quizzly" },
];

export interface TickResult {
  durationMs: number;
  error?: string;
  method: "GET" | "POST";
  ok: boolean;
  path: string;
  status?: number;
}

export interface CronReport {
  failed: number;
  finishedAt: string;
  ok: number;
  ticks: TickResult[];
}

/** Un secret absent vaut un tick silencieusement non exécuté : on refuse de partir. */
interface CronConfig {
  base: string;
  secret: string;
}

/**
 * LE PRÉCONTRÔLE DE LA CIBLE
 *
 * Un tick qui répond 404 ne dit pas « la route a échoué » : il dit « cette
 * route n'existe pas sur cette cible ». Les deux causes sont très différentes
 * — une route absente du déploiement visé (version trop ancienne), ou une URL
 * qui ne pointe pas vers l'application Next du tout. Le backend Val Town, lui,
 * répond « 404 Not Found » sur TOUTES ses routes : les ticks y sont muets,
 * et sans précontrôle le journal dit seulement « HTTP 404 » cinq fois de
 * suite, sans jamais nommer la cause.
 *
 * Le précontrôle interroge une route qui existe dans tous les déploiements et
 * qui ne déclenche aucun effet de bord : `/api/app-version`. Un 404 dessus
 * signifie que la cible n'est pas l'application mAI, et la run s'arrête là,
 * avec un message qui le dit.
 */
const PRECONTROLE_PATH = "/api/app-version";
const PRECONTROLE_BUDGET_MS = 15_000;

/** Un corps de réponse est une trace, pas une archive : borné, sinon il noie le journal. */
const CORPS_MAX = 400;

function env(name: string): string | undefined {
  return typeof Deno === "undefined" ? process.env[name] : Deno.env.get(name);
}

/**
 * L'hôte du backend Val Town expose les API du backend, pas les routes cron
 * de l'application Next. Y pointer `APP_URL` produit cinq 404 muets.
 */
function estHoteBackend(base: string): boolean {
  try {
    return /(^|\.)val\.run$/i.test(new URL(base).hostname);
  } catch {
    return false;
  }
}

function configure(): CronConfig {
  const base = env("APP_URL")?.trim();
  const rawSecret = env("CRON_SECRET");
  const secret = rawSecret
    ?.trim()
    .replace(/^["']+|["']+$/g, "")
    .trim();
  const manquants = [
    ...(base ? [] : ["APP_URL"]),
    ...(secret ? [] : ["CRON_SECRET"]),
  ];
  if (manquants.length > 0) {
    throw new Error(
      `Configuration incomplète, variables manquantes : ${manquants.join(", ")}`
    );
  }
  // Un slash final produirait `//api/cron/agent` : les routes Next le
  // redirigeraient, mais le tick ne serait plus celui documenté.
  const normalise = base!.replace(/\/+$/, "");
  if (estHoteBackend(normalise)) {
    throw new Error(
      `APP_URL pointe vers le backend Val Town (${normalise}) : les routes cron appartiennent à l'application Next, pas au backend.`
    );
  }
  return { base: normalise, secret: secret! };
}

/**
 * Vérifie que la cible est bien l'application mAI AVANT de lancer les ticks.
 *
 * Un précontrôle raté doit arrêter la run : cinq ticks sur une cible fausse
 * coûtent cinq minutes pour apprendre la même chose cinq fois.
 */
async function verifierCible(config: CronConfig): Promise<void> {
  const url = `${config.base}${PRECONTROLE_PATH}`;
  let reponse: Response;
  try {
    reponse = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(PRECONTROLE_BUDGET_MS),
    });
  } catch (error) {
    // Injoignable : les ticks diront la même chose, avec leur propre message.
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[cron] Précontrôle impossible sur ${url} : ${message}`);
    return;
  }
  if (reponse.status === 404) {
    throw new Error(
      `APP_URL ne pointe pas vers l'application mAI : ${url} répond 404. Les routes cron (/api/cron/**) n'existent que dans l'application Next.`
    );
  }
  if (!reponse.ok) {
    console.warn(
      `[cron] Précontrôle : ${url} a répondu HTTP ${reponse.status} — les ticks sont lancés quand même.`
    );
  }
}

async function callTick(
  config: CronConfig,
  tick: CronTick
): Promise<TickResult> {
  const startedAt = Date.now();
  const url = `${config.base}${tick.path}`;
  const headers: Record<string, string> = {
    accept: "application/json",
    authorization: `Bearer ${config.secret}`,
    "x-cron-secret": config.secret,
  };
  if (tick.method === "POST") {
    headers["content-type"] = "application/json";
  }
  try {
    const response = await fetch(url, {
      headers,
      method: tick.method,
      signal: AbortSignal.timeout(tick.budgetMs),
    });
    const body = (await response.text().catch(() => "")).slice(0, CORPS_MAX);
    const durationMs = Date.now() - startedAt;
    if (response.ok) {
      console.log(
        `[cron] ${tick.method} ${tick.path} → HTTP ${response.status} (${durationMs} ms) ${body}`
      );
      return {
        durationMs,
        method: tick.method,
        ok: true,
        path: tick.path,
        status: response.status,
      };
    }
    // 404 n'est pas « la route a échoué » : c'est « la route n'existe pas
    // ici ». Le dire dans le journal évite de relire le tick comme un bug
    // de la route alors que le déploiement ou l'URL est en cause.
    const erreur =
      response.status === 404
        ? `HTTP 404 — la route n'existe pas sur ${config.base} (déploiement trop ancien, ou APP_URL erroné)`
        : `HTTP ${response.status}`;
    console.error(
      `[cron] ${tick.method} ${tick.path} → ${erreur} (${durationMs} ms) ${body}`
    );
    return {
      durationMs,
      error: erreur,
      method: tick.method,
      ok: false,
      path: tick.path,
      status: response.status,
    };
  } catch (error) {
    // AbortSignal.timeout inclus : un tick trop lent est un échec de ce tick,
    // jamais la mort du val.
    const message = error instanceof Error ? error.message : String(error);
    const durationMs = Date.now() - startedAt;
    console.error(
      `[cron] ${tick.method} ${tick.path} → ${message} (${durationMs} ms)`
    );
    return {
      durationMs,
      error: message,
      method: tick.method,
      ok: false,
      path: tick.path,
    };
  }
}

/**
 * Un tick complet : les quatre routes, en parallèle, sans qu'un échec en masque
 * un autre. Rejette si l'un d'eux a échoué, pour que la run du val soit rouge.
 */
export async function runHostCron(): Promise<CronReport> {
  const config = configure();
  // Avant les ticks : une cible qui ne sert pas l'application mAI ne peut
  // répondre qu'en 404. Le dire tout de suite vaut mieux que cinq ticks
  // muets sur cinq minutes.
  await verifierCible(config);
  // `callTick` ne rejette jamais : c'est ce qui rend `Promise.all` sûr ici, les
  // quatre appels étant toujours attendus avant de rendre la main.
  const ticks = await Promise.all(TICKS.map((tick) => callTick(config, tick)));
  const failed = ticks.filter((tick) => !tick.ok);
  if (failed.length > 0) {
    throw new Error(
      `${failed.length} tick(s) en échec : ${failed
        .map((tick) => `${tick.path} (${tick.error})`)
        .join(", ")}`
    );
  }
  return {
    failed: 0,
    finishedAt: new Date().toISOString(),
    ok: ticks.length,
    ticks,
  };
}

/**
 * Point d'entrée du déclencheur CRON de Val Town, à la signature documentée
 * `cronValHandler`. L'export par défaut ci-dessous sert les hôtes Deno qui
 * appellent la valeur par défaut du module, comme le val catalogue de modèles.
 */
export async function cronValHandler(): Promise<CronReport> {
  return await runHostCron();
}

export default async function cronHandler(): Promise<CronReport> {
  return await runHostCron();
}

// Exécution locale : `pnpm exec tsx cron.ts`. Sur Val Town, `import.meta.url`
// est une URL https du runtime, donc ce bloc ne s'exécute jamais : il ne peut
// pas doubler le déclencheur CRON.
//
// L'attente est encapsulée dans une fonction asynchrone : le dépôt est un
// paquet CommonJS (`package.json` sans `"type": "module"`), et l'attente de
// premier niveau n'y est pas compilable. Sans cette encapsulation, la
// commande documentée ne démarrait pas — « Top-level await is currently not
// supported with the "cjs" output format » — et le seul moyen de rejouer un
// tick depuis le poste de travail devenait le déploiement.
const invokedFile = process.argv[1];
if (
  import.meta.url.startsWith("file:") &&
  invokedFile &&
  path.resolve(invokedFile) === fileURLToPath(import.meta.url)
) {
  void (async () => {
    const { loadLocalEnv } = await import("./cli-env.ts");
    loadLocalEnv();
    await runHostCron().catch((error) => {
      console.error("[cron] Échec :", error.message);
      process.exitCode = 1;
    });
  })();
}
