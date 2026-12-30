import { stdin as input, stdout as output } from "node:process";
import * as readline from "node:readline/promises";
import { openAdminHtml } from "./admin-browser.ts";
import { runCodeApiManager } from "./admin-code-api.ts";
import {
  generateRandomCode,
  initSubscriptionTables,
  runSubscriptionCodeManager,
} from "./admin-codes.ts";
import {
  initCustomersTable,
  runCustomerAccountManager,
} from "./admin-customers.ts";
import { runNewsletterStudio } from "./admin-email.ts";
import { runFormManager } from "./admin-forms.ts";
import { runInternalModelsManager } from "./admin-internal-models.ts";
import {
  generateMaintenanceAccessCode,
  runMaintenanceManager,
} from "./admin-maintenance.ts";
import { runMayComputerManager, runMayFlagsManager } from "./admin-may.ts";
import { createConflictResolver, runModelManager } from "./admin-models.ts";
import { runMusicManager } from "./admin-music.ts";
import {
  ADMIN_COMMANDS,
  type AdminCommandDef,
  findCommandByFlagOrCmd,
  renderHelp,
  renderMenu,
  resolveCommand,
} from "./admin-navigation.ts";
import {
  runNotificationManager,
  sendNewsNotificationToEligibleUsers,
} from "./admin-notifications.ts";
import { runPromoModelsManager } from "./admin-promo-models.ts";
import {
  crediterQuizzly,
  runQuizzlyCreditManager,
  runQuizzlyShopManager,
} from "./admin-quizzly.ts";
import {
  resetAllUsage,
  resetApiUsage,
  resetAudioUsage,
  resetImageUsage,
  resetMaiUsage,
} from "./admin-quotas.ts";
import { isBackOrCancel, isYes, sql, waitEnter } from "./admin-shared.ts";
import {
  isTtyInteractive,
  renderAdminHeader,
  selectFromPalette,
  shortTransition,
  tui,
  withActivity,
} from "./admin-tui.ts";
import { runDiagnosticManager, runVerifyManager } from "./admin-verify.ts";
import {
  applyVersionToAll,
  isValidVersion,
  runVersionManager,
} from "./admin-versions.ts";
import { updateModels } from "./updateModels.ts";

export {
  generateMaintenanceAccessCode,
  generateRandomCode,
  initCustomersTable,
  initSubscriptionTables,
  resetAllUsage,
  resetApiUsage,
  resetAudioUsage,
  resetImageUsage,
  resetMaiUsage,
  runCustomerAccountManager,
  runMaintenanceManager,
  runNotificationManager,
  runSubscriptionCodeManager,
  sendNewsNotificationToEligibleUsers,
};

async function runModelScheduleNow(rl?: readline.Interface) {
  console.log(
    `\n${tui.bold("Synchronisation des modèles (OpenRouter & CometAPI)...")}`
  );
  if (!rl) {
    console.log(
      tui.dim(
        "  Mode automatique : les conflits conservent la version en base de données."
      )
    );
  }
  const result = rl
    ? await updateModels(sql, { resolveConflict: createConflictResolver(rl) })
    : await withActivity("Synchronisation des modèles…", () =>
        updateModels(sql, {})
      );
  if (result.skipped) {
    console.log(
      tui.warn(
        "  Une synchronisation plus récente a été conservée ; aucun changement appliqué."
      )
    );
  } else {
    console.log(
      tui.ok(
        `  Catalogue rafraîchi : ${result.upserted} modèle(s) synchronisé(s), ${result.retired} archivé(s).`
      )
    );
    if ("chatCount" in result) {
      console.log(
        `  Répartition : ${result.chatCount} Chat, ${result.audioCount} Audio, ${result.imageCount} Image.`
      );
      console.log(
        `  Fournisseurs : ${result.openrouterCount} OpenRouter, ${result.cometCount} CometAPI.`
      );
    }
    if ("conflicts" in result && result.conflicts) {
      const summary = [
        `base de données: ${result.conflictsKeptInDatabase}`,
        `amont: ${result.conflictsTakenFromUpstream}`,
      ];
      if ("conflictsDeleted" in result && result.conflictsDeleted) {
        summary.push(`supprimé(s): ${result.conflictsDeleted}`);
      }
      console.log(
        tui.warn(`  Conflits : ${result.conflicts} (${summary.join(", ")}).`)
      );
    }
  }
  return result;
}

async function executeDirectCommand(
  command: AdminCommandDef,
  params: string[]
): Promise<void> {
  if (command.flag === "--notify-news") {
    const title = params[0]?.trim();
    if (!title || params.length > 3 || params.some((s) => s.startsWith("--"))) {
      console.error(`Usage : bun admin ${command.cmd} ${command.usage ?? ""}`);
      process.exitCode = 1;
      return;
    }
    await sendNewsNotificationToEligibleUsers(
      title,
      params[1] || null,
      params[2] || null
    );
    return;
  }

  if (command.flag === "--quizzly-credit") {
    const target = params[0] ?? "";
    const gems = Number(params[1] ?? 0);
    const xp = Number(params[2] ?? 0);
    if (
      params.length !== 3 ||
      !target ||
      !Number.isInteger(gems) ||
      !Number.isInteger(xp) ||
      gems < 0 ||
      xp < 0 ||
      (gems === 0 && xp === 0)
    ) {
      console.error(`Usage : bun admin ${command.cmd} ${command.usage ?? ""}`);
      process.exitCode = 1;
      return;
    }
    const ok = await crediterQuizzly(target, gems, xp);
    if (!ok) process.exitCode = 1;
    return;
  }

  if (command.flag === "--set-version") {
    const version = params[0] ?? "";
    if (params.length !== 1 || !isValidVersion(version)) {
      console.error(`Usage : bun admin ${command.cmd} ${command.usage ?? ""}`);
      process.exitCode = 1;
      return;
    }
    const result = await applyVersionToAll(version);
    console.log(
      `Version ${version} appliquée à ${result.updated.length} paquet(s), ${result.unchanged.length} inchangé(s), ${result.errors.length} erreur(s).`
    );
    for (const error of result.errors) console.error(`  ${error}`);
    if (result.errors.length) process.exitCode = 1;
    return;
  }

  if (command.flag === "--may-flags") {
    await runMayFlagsManager(undefined, params);
    return;
  }

  if (command.flag === "--may-computer") {
    await runMayComputerManager(undefined, params);
    return;
  }

  if (command.flag === "--internal-models") {
    await runInternalModelsManager(undefined, params);
    return;
  }

  if (command.flag === "--promo-models") {
    if (params.length > 0 || !isTtyInteractive()) {
      await runPromoModelsManager(sql, undefined, params);
      return;
    }
  }

  if (command.flag === "--code-api") {
    if (params.length > 0) {
      await runCodeApiManager(undefined, params);
      return;
    }
    if (!isTtyInteractive()) {
      await runCodeApiManager(undefined, ["status"]);
      return;
    }
  }

  if (command.flag === "--music") {
    if (params.length > 0 || !isTtyInteractive()) {
      await runMusicManager(undefined, params);
      return;
    }
  }

  if (command.flag === "--verify") {
    if (params.length > 0 || !isTtyInteractive()) {
      await runVerifyManager(undefined, params);
      return;
    }
  }

  if (command.flag === "--diagnostic") {
    await runDiagnosticManager();
    return;
  }

  if (params.length > 0) {
    console.error(`Arguments inattendus pour ${command.cmd}.`);
    process.exitCode = 1;
    return;
  }

  if (command.flag === "--html") {
    await openAdminHtml();
    return;
  }
  if (command.flag === "--update-models") {
    await runModelScheduleNow();
    return;
  }
  if (command.flag === "--reset-api") {
    await resetApiUsage(true);
    return;
  }
  if (command.flag === "--reset-mai") {
    await resetMaiUsage(true);
    return;
  }
  if (command.flag === "--reset-images") {
    await resetImageUsage();
    return;
  }
  if (command.flag === "--reset-audio") {
    await resetAudioUsage(true);
    return;
  }
  if (command.flag === "--reset-all") {
    await resetAllUsage(true);
    return;
  }
  if (command.flag === "--codes") {
    await runSubscriptionCodeManager();
    return;
  }
  if (command.flag === "--customers") {
    await runCustomerAccountManager();
    return;
  }
  if (command.flag === "--newsletter") {
    await runNewsletterStudio();
    return;
  }
  if (command.flag === "--notifications") {
    await runNotificationManager();
    return;
  }

  const rl = readline.createInterface({ input, output });
  try {
    await dispatchWithRl(command.id, rl);
  } finally {
    rl.close();
  }
}

async function dispatchWithRl(
  choiceId: string,
  rl: readline.Interface
): Promise<void> {
  switch (choiceId) {
    case "1":
      await resetApiUsage(true);
      await waitEnter(rl);
      break;
    case "2":
      await resetMaiUsage(true);
      await waitEnter(rl);
      break;
    case "3":
      await resetImageUsage();
      await waitEnter(rl);
      break;
    case "4":
      await resetAudioUsage(true);
      await waitEnter(rl);
      break;
    case "5":
      await resetAllUsage(true, rl);
      await waitEnter(rl);
      break;
    case "6":
      await runSubscriptionCodeManager(rl);
      break;
    case "7":
      await runCustomerAccountManager(rl);
      break;
    case "22":
      await runMayFlagsManager(rl);
      break;
    case "23":
      await runMayComputerManager(rl);
      break;
    case "24":
      await runInternalModelsManager(rl);
      break;
    case "25":
      await runCodeApiManager(rl);
      break;
    case "26":
      await runMusicManager(rl);
      break;
    case "27":
      await runVerifyManager(rl);
      break;
    case "28":
      await runDiagnosticManager(rl);
      break;
    case "29":
      await runPromoModelsManager(sql, rl);
      break;
    case "8":
      await runNewsletterStudio();
      await waitEnter(rl);
      break;
    case "9":
      await runNotificationManager(rl);
      break;
    case "10":
      await runFormManager(sql, rl);
      await waitEnter(rl);
      break;
    case "11":
      await runModelManager(sql, rl);
      await waitEnter(rl);
      break;
    case "12":
      await runModelScheduleNow(rl);
      await waitEnter(rl);
      break;
    case "13":
      await runQuizzlyShopManager(rl);
      await waitEnter(rl);
      break;
    case "14":
      await runQuizzlyCreditManager(rl);
      await waitEnter(rl);
      break;
    case "15":
      await runMaintenanceManager(sql, rl);
      await waitEnter(rl);
      break;
    case "16":
      await openAdminHtml();
      break;
    case "18":
      await runVersionManager(rl);
      await waitEnter(rl);
      break;
    case "20":
      await runQuizzlyShopManager(rl);
      await waitEnter(rl);
      break;
    default:
      console.log(tui.warn(`Action non prise en charge en menu : ${choiceId}`));
      break;
  }
}

async function runClassicMenu(): Promise<void> {
  const completions = [
    ...new Set([
      ...ADMIN_COMMANDS.flatMap((c) => [c.id, ...c.aliases]),
      "palette",
      "aide",
      "quitter",
    ]),
  ];

  const rl = readline.createInterface({
    input,
    output,
    completer: (line: string) => [
      completions.filter((word) => word.startsWith(line.toLowerCase())),
      line,
    ],
  });

  let filter = "";
  let running = true;

  try {
    while (running) {
      console.log(renderAdminHeader("Menu structuré"));
      console.log(renderMenu(filter));
      if (filter) {
        console.log(
          tui.dim(`Filtre actif : « ${filter} » · / pour réinitialiser`)
        );
      }

      const raw = (await rl.question("\nmAI admin › ")).trim();
      const lower = raw.toLowerCase();

      if (lower === "quitter" || lower === "0" || isBackOrCancel(lower)) {
        running = false;
        console.log(
          tui.dim("\nFermeture de la console d'administration mAI.\n")
        );
        continue;
      }
      if (lower === "palette") {
        rl.close();
        await runInteractivePalette();
        return;
      }
      if (lower.startsWith("/")) {
        filter = raw.slice(1).trim();
        continue;
      }
      if (["?", "aide", "help"].includes(lower)) {
        filter = "";
        continue;
      }

      const choiceId = resolveCommand(lower) ?? lower;
      const command = ADMIN_COMMANDS.find((c) => c.id === choiceId);
      if (!command) {
        console.log(tui.warn(`Choix invalide : « ${raw} ».`));
        continue;
      }

      if (command.confirm && command.id !== "5") {
        const answer = await rl.question(
          `${command.label} pour tous les utilisateurs ? (o/N) : `
        );
        if (!isYes(answer)) {
          console.log(tui.dim("Opération annulée."));
          continue;
        }
      }

      if (command.usage && !command.optionalUsage) {
        console.log(
          tui.dim(
            `Pour cette action à arguments, utilisez : bun admin ${command.cmd} ${command.usage}`
          )
        );
        continue;
      }

      try {
        await dispatchWithRl(command.id, rl);
      } catch (err) {
        console.error(
          tui.err(
            `Erreur : ${err instanceof Error ? err.message : String(err)}`
          )
        );
        await waitEnter(rl);
      }
    }
  } finally {
    rl.close();
  }
}

async function runInteractivePalette(): Promise<void> {
  const paletteChoices = [
    ...ADMIN_COMMANDS.filter((c) => !c.usage || c.optionalUsage),
    {
      id: "menu",
      group: "Navigation",
      label: "Menu classique complet par domaines",
      cmd: "menu",
      flag: "",
      aliases: ["menu"],
    } as const,
  ];

  const picked = await selectFromPalette(paletteChoices);
  if (!picked) {
    return;
  }

  if (picked.id === "menu") {
    await runClassicMenu();
    return;
  }

  if ("confirm" in picked && picked.confirm) {
    const rl = readline.createInterface({ input, output });
    try {
      const answer = await rl.question(
        `${picked.label} pour tous les utilisateurs ? Tapez « oui » : `
      );
      if (answer.trim().toLowerCase() !== "oui") {
        console.log(tui.dim("Annulé. Aucun quota modifié."));
        return;
      }
    } finally {
      rl.close();
    }
  }

  await shortTransition(`Ouverture : ${picked.label}…`);
  console.log(tui.bold(`\n› ${picked.label}`));
  await executeDirectCommand(picked as AdminCommandDef, []);
}

export async function runAdminCli(): Promise<void> {
  const args = process.argv.slice(2);
  const first = args[0]?.trim();

  if (first && ["--help", "-h", "aide", "help"].includes(first.toLowerCase())) {
    console.log(renderHelp());
    return;
  }

  if (first?.toLowerCase() === "menu") {
    await runClassicMenu();
    return;
  }

  if (args.length > 0) {
    const found = findCommandByFlagOrCmd(args);
    if (!found) {
      throw new Error(
        `Commande inconnue : « ${args.join(" ")} ». Utilisez « bun admin --help ».`
      );
    }
    await executeDirectCommand(found.command, found.params);
    return;
  }

  if (!isTtyInteractive()) {
    console.log(renderHelp());
    return;
  }

  await runInteractivePalette();
}

if (
  import.meta.url === `file://${process.argv[1]}` ||
  process.argv[1]?.endsWith("admin.ts")
) {
  runAdminCli().catch((err) => {
    console.error(
      tui.err(`[ERREUR] ${err instanceof Error ? err.message : String(err)}`)
    );
    process.exit(1);
  });
}
