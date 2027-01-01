import type * as readline from "node:readline/promises";
import {
  clearStoredMaiDevApiConfig,
  DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE,
  DEFAULT_MAI_CODE_API_BASE,
  describeMaiCodeApiBase,
  isInsecureRemoteApiBase,
  parseMaiCodeApiBaseInput,
  writeStoredMaiDevApiConfig,
} from "../apps/code/packages/auth/src/api-base";
import { isBackOrCancel, waitEnter } from "./admin-shared";
import { tui } from "./admin-tui";

/**
 * Sélecteur de l'URL d'API utilisée par `apps/code` en mode développement
 * (`bun dev`), sans accès à la base de données.
 *
 * La préférence est stockée dans le dossier de données local (`dev-api.json`,
 * permissions 0600) et n'est lue qu'en mode local (`MAI_CODE_LOCAL=1` / canal
 * `local`), jamais dans un binaire de production.
 */

function getDevEnv(
  env: Record<string, string | undefined> = process.env
): Record<string, string | undefined> {
  return {
    ...env,
    MAI_CODE_LOCAL: "1",
    MAI_CODE_CHANNEL: "local",
  };
}

function formatSourceLabel(
  status: ReturnType<typeof describeMaiCodeApiBase>
): string {
  if (status.source === "env") {
    return `variable d’environnement ${status.envVar}`;
  }
  if (status.source === "dev-config") {
    const preset = status.stored?.preset;
    if (preset === "prod") return "sélection dev (Production)";
    if (preset === "local") return "sélection dev (Local)";
    return "sélection dev (URL personnalisée)";
  }
  return "défaut (Production)";
}

function printCodeApiStatus(
  env: Record<string, string | undefined> = process.env
): void {
  const status = describeMaiCodeApiBase(getDevEnv(env));
  console.log(`\n${tui.bold("URL d’API de apps/code (bun dev)")}`);
  console.log(`  URL active : ${tui.ok(status.apiBase)}`);
  console.log(`  Source     : ${formatSourceLabel(status)}`);
  console.log(`  Fichier    : ${tui.dim(status.configPath)}`);
  if (status.source === "env") {
    console.log(
      tui.warn(
        `  Attention : ${status.envVar} surcharge la sélection enregistrée dans ce shell.`
      )
    );
  }
  if (status.stored && status.source === "env") {
    console.log(
      `  Enregistrée: ${tui.dim(`${status.stored.apiBase} (${status.stored.preset})`)}`
    );
  }
  if (isInsecureRemoteApiBase(status.apiBase)) {
    console.log(
      tui.warn(
        "  Attention : HTTP non chiffré hors loopback (le jeton de session transite en clair)."
      )
    );
  }
}

function printChangeNotes(
  previousApiBase: string,
  nextApiBase: string,
  env: Record<string, string | undefined>
): void {
  const status = describeMaiCodeApiBase(getDevEnv(env));
  if (status.source === "env") {
    console.log(
      tui.warn(
        `  Note : ${status.envVar} est défini dans cet environnement et reste prioritaire sur la sélection.`
      )
    );
  }
  if (isInsecureRemoteApiBase(nextApiBase)) {
    console.log(
      tui.warn(
        "  Attention : HTTP non chiffré hors loopback (utilisez HTTPS hors réseau local de confiance)."
      )
    );
  }
  if (previousApiBase !== nextApiBase) {
    console.log(
      tui.dim(
        "  Le serveur d’arrière-plan local redémarrera automatiquement au prochain « bun dev »."
      )
    );
    console.log(
      tui.dim(
        "  Si l’environnement change de secret de session, reconnectez-vous avec « mai login »."
      )
    );
  }
}

export async function runCodeApiManager(
  rl?: readline.Interface,
  args: string[] = [],
  env: Record<string, string | undefined> = process.env
): Promise<void> {
  const devEnv = getDevEnv(env);

  if (args.length > 1) {
    console.error(
      tui.err(
        "Usage : bun admin code api [prod | local | reset | status | <url>]"
      )
    );
    process.exitCode = 1;
    return;
  }

  if (args.length === 1) {
    const raw = args[0]?.trim() ?? "";
    const lower = raw.toLowerCase();

    if (
      lower === "status" ||
      lower === "show" ||
      lower === "statut" ||
      lower === "get"
    ) {
      printCodeApiStatus(env);
      return;
    }

    const before = describeMaiCodeApiBase(devEnv).apiBase;

    if (lower === "reset" || lower === "default" || lower === "clear") {
      const updated = clearStoredMaiDevApiConfig(devEnv);
      const after = describeMaiCodeApiBase(devEnv).apiBase;
      console.log(
        updated
          ? tui.ok(`Sélection réinitialisée : ${after} (défaut).`)
          : tui.dim(`Aucune sélection enregistrée. Défaut actif : ${after}.`)
      );
      printChangeNotes(before, after, env);
      return;
    }

    const parsed = parseMaiCodeApiBaseInput(raw);
    if (!parsed.ok) {
      console.error(tui.err(parsed.error));
      process.exitCode = 1;
      return;
    }

    const saved = writeStoredMaiDevApiConfig(raw, devEnv);
    console.log(
      tui.ok(`URL d’API dev enregistrée : ${saved.apiBase} (${saved.preset}).`)
    );
    printChangeNotes(before, saved.apiBase, env);
    return;
  }

  if (!rl) {
    printCodeApiStatus(env);
    console.log(
      tui.dim(
        "\nUsage : bun admin code api [prod | local | reset | status | <url>]"
      )
    );
    return;
  }

  while (true) {
    printCodeApiStatus(env);
    console.log(
      `\n  ${tui.bold("1")}  Production  ${tui.dim(DEFAULT_MAI_CODE_API_BASE)}`
    );
    console.log(
      `  ${tui.bold("2")}  Local       ${tui.dim(DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE)}`
    );
    console.log(`  ${tui.bold("3")}  URL personnalisée`);
    console.log(`  ${tui.bold("4")}  Réinitialiser (défaut)`);
    console.log(`  ${tui.bold("0")}  Retour`);

    const choice = (await rl.question("\nAPI apps/code › "))
      .trim()
      .toLowerCase();
    if (!choice || isBackOrCancel(choice)) {
      return;
    }

    const before = describeMaiCodeApiBase(devEnv).apiBase;

    if (choice === "1" || choice === "prod" || choice === "production") {
      const saved = writeStoredMaiDevApiConfig("prod", devEnv);
      console.log(
        tui.ok(`\nURL d’API dev définie sur Production : ${saved.apiBase}`)
      );
      printChangeNotes(before, saved.apiBase, env);
      await waitEnter(rl);
      return;
    }

    if (choice === "2" || choice === "local" || choice === "localhost") {
      const saved = writeStoredMaiDevApiConfig("local", devEnv);
      console.log(
        tui.ok(`\nURL d’API dev définie sur Local : ${saved.apiBase}`)
      );
      printChangeNotes(before, saved.apiBase, env);
      await waitEnter(rl);
      return;
    }

    if (choice === "3" || choice === "custom" || choice === "url") {
      const rawUrl = (
        await rl.question(
          "\nNouvelle URL HTTP(S) (ex. http://127.0.0.1:3001 ou https://preview.vercel.app) : "
        )
      ).trim();
      if (!rawUrl || isBackOrCancel(rawUrl)) {
        continue;
      }
      const parsed = parseMaiCodeApiBaseInput(rawUrl);
      if (!parsed.ok) {
        console.error(tui.err(parsed.error));
        await waitEnter(rl);
        continue;
      }
      const saved = writeStoredMaiDevApiConfig(rawUrl, devEnv);
      console.log(tui.ok(`\nURL d’API dev enregistrée : ${saved.apiBase}`));
      printChangeNotes(before, saved.apiBase, env);
      await waitEnter(rl);
      return;
    }

    if (choice === "4" || choice === "reset" || choice === "default") {
      clearStoredMaiDevApiConfig(devEnv);
      const after = describeMaiCodeApiBase(devEnv).apiBase;
      console.log(tui.ok(`\nSélection réinitialisée : ${after} (défaut).`));
      printChangeNotes(before, after, env);
      await waitEnter(rl);
      return;
    }

    console.log(tui.warn(`Choix invalide : « ${choice} ».`));
  }
}
