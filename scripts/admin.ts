import { stdin as input, stdout as output } from "node:process";
import * as readline from "node:readline/promises";
import {
  runBlackworldShopManager,
  runShopHubManager,
} from "./admin-blackworld.ts";
import { openAdminHtml } from "./admin-browser.ts";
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
import {
  generateMaintenanceAccessCode,
  runMaintenanceManager,
} from "./admin-maintenance.ts";
import { createConflictResolver, runModelManager } from "./admin-models.ts";
import { renderMenu, resolveCommand } from "./admin-navigation.ts";
import {
  runNotificationManager,
  sendNewsNotificationToEligibleUsers,
} from "./admin-notifications.ts";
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
import { c, isBackOrCancel, isYes, sql, waitEnter } from "./admin-shared.ts";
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
    `\n${c.cyan}🔄 Exécution manuelle de la synchronisation des modèles (OpenRouter & CometAPI)...${c.reset}`
  );
  if (!rl) {
    console.log(
      ` ${c.dim}ℹ️  Mode automatique : les conflits conserveront la version de la base de données.${c.reset}`
    );
  }
  const result = rl
    ? await updateModels(sql, { resolveConflict: createConflictResolver(rl) })
    : await withActivity("Synchronisation des modèles…", () =>
        updateModels(sql, {})
      );
  if (result.skipped) {
    console.log(
      ` ${c.brightYellow}ℹ️  Une synchronisation plus récente a été conservée ; aucun changement appliqué.${c.reset}`
    );
  } else {
    console.log(
      ` ${c.brightGreen}✅ Catalogue rafraîchi : ${result.upserted} modèle(s) synchronisé(s), ${result.retired} archivé(s).${c.reset}`
    );
    if ("chatCount" in result) {
      console.log(
        `   📊 Répartition : ${result.chatCount} Chat, ${result.audioCount} Audio, ${result.imageCount} Image.`
      );
      console.log(
        `   🏢 Fournisseurs : ${result.openrouterCount} OpenRouter, ${result.cometCount} CometAPI.`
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
        `   ⚠️  Conflits : ${result.conflicts} (${summary.join(", ")}).`
      );
    }
  }
  return result;
}

// ─────────────────────────────────────────────
// 10. MENU PRINCIPAL & DISPATCHER CLI
// ─────────────────────────────────────────────
const shortcuts = new Map<string, string>([
  ["modeles sync", "--update-models"],
  ["modeles liste", "--models"],
  ["clients", "--customers"],
  ["boutiques", "--shops"],
  ["maintenance", "--maintenance"],
  ["versions", "--versions"],
  ["aide", "--help"],
]);

const terminalEffects = () =>
  Boolean(
    output.isTTY &&
      process.env.TERM !== "dumb" &&
      process.env.NO_COLOR === undefined
  );

async function withActivity<T>(
  label: string,
  work: () => Promise<T>
): Promise<T> {
  if (!terminalEffects() || process.env.MAI_NO_ANIMATION === "1") return work();
  const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
  let frame = 0;
  const draw = () =>
    output.write(
      `\r${c.cyan}${frames[frame++ % frames.length]}${c.reset} ${label}`
    );
  draw();
  const timer = setInterval(draw, 100);
  try {
    return await work();
  } finally {
    clearInterval(timer);
    output.write("\r\x1b[2K");
  }
}

export async function runAdminCli() {
  const args = process.argv.slice(2);
  const shortcut = shortcuts.get(
    args.join(" ").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  );
  if (shortcut) args.splice(0, args.length, shortcut);
  if (args.length === 1 && args[0] === "menu") args.pop();
  if (["--help", "-h"].includes(args[0] ?? "")) {
    console.log(
      [
        "🛠  Administration mAI · sans argument : ouvrir le menu interactif",
        `Raccourcis : menu · ${[...shortcuts.keys()].join(" · ")}`,
        "Animation : MAI_NO_ANIMATION=1 pour la désactiver.",
        "",
        "Quotas (sans confirmation CLI) : --reset-api, --reset-mai, --reset-images, --reset-audio, --reset-all",
        "Accès : --codes, --customers",
        "Communication : --newsletter, --notifications, --forms",
        '  --notify-news "Titre" ["Message"] ["Lien"]',
        "Modèles : --models, --update-models (alias : --models-cron)",
        "Boutiques : --shops (--boutiques), --quizzly-shop, --blackworld-shop (--bw-shop)",
        "  --quizzly-credit <pseudo|email|id> <gemmes> <xp>",
        "Infrastructure : --maintenance (--maint), --versions, --set-version <x.y.z>",
      ].join("\n")
    );
    return;
  }
  if (args.includes("--update-models") || args.includes("--models-cron")) {
    await runModelScheduleNow();
    return;
  }
  if (args.includes("--models")) {
    const rl = readline.createInterface({ input, output });
    try {
      await runModelManager(sql, rl);
    } finally {
      rl.close();
    }
    return;
  }
  if (args.includes("--reset-api")) {
    await resetApiUsage(true);
    process.exit(0);
  }
  if (args.includes("--reset-mai")) {
    await resetMaiUsage(true);
    process.exit(0);
  }
  if (args.includes("--reset-images")) {
    await resetImageUsage();
    process.exit(0);
  }
  if (args.includes("--reset-audio")) {
    await resetAudioUsage(true);
    process.exit(0);
  }
  if (args.includes("--reset-all")) {
    await resetAllUsage(true);
    process.exit(0);
  }
  if (args.includes("--codes")) {
    await runSubscriptionCodeManager();
    process.exit(0);
  }
  if (args.includes("--customers")) {
    await runCustomerAccountManager();
    process.exit(0);
  }
  if (args.includes("--newsletter")) {
    await runNewsletterStudio();
    process.exit(0);
  }
  if (args.includes("--notify-news")) {
    const idx = args.indexOf("--notify-news");
    const title = args[idx + 1];
    const body = args[idx + 2] || null;
    const link = args[idx + 3] || null;
    if (!title) {
      console.error('❌ Usage : --notify-news "Titre" ["Body"] ["Link"]');
      process.exit(1);
    }
    await sendNewsNotificationToEligibleUsers(title, body, link);
    process.exit(0);
  }
  if (args.includes("--notifications")) {
    await runNotificationManager();
    process.exit(0);
  }
  if (args.includes("--forms")) {
    const rl = readline.createInterface({ input, output });
    try {
      await runFormManager(sql, rl);
    } finally {
      rl.close();
    }
    process.exit(0);
  }
  if (args.includes("--quizzly-shop")) {
    const rl = readline.createInterface({ input, output });
    try {
      await runQuizzlyShopManager(rl);
    } finally {
      rl.close();
    }
    process.exit(0);
  }
  if (args.includes("--blackworld-shop") || args.includes("--bw-shop")) {
    const rl = readline.createInterface({ input, output });
    try {
      await runBlackworldShopManager(rl);
    } finally {
      rl.close();
    }
    process.exit(0);
  }
  if (args.includes("--shops") || args.includes("--boutiques")) {
    const rl = readline.createInterface({ input, output });
    try {
      await runShopHubManager(rl);
    } finally {
      rl.close();
    }
    process.exit(0);
  }
  if (args.includes("--quizzly-credit")) {
    const idx = args.indexOf("--quizzly-credit");
    const cible = args[idx + 1] ?? "";
    const gems = Number(args[idx + 2] ?? 0);
    const xp = Number(args[idx + 3] ?? 0);
    if (
      !cible ||
      !Number.isInteger(gems) ||
      !Number.isInteger(xp) ||
      gems < 0 ||
      xp < 0 ||
      (gems === 0 && xp === 0)
    ) {
      console.error(
        '❌ Usage : --quizzly-credit "<pseudo|email|id>" <gemmes> <xp>'
      );
      process.exit(1);
    }
    const ok = await crediterQuizzly(cible, gems, xp);
    process.exit(ok ? 0 : 1);
  }
  if (args.includes("--maintenance") || args.includes("--maint")) {
    const rl = readline.createInterface({ input, output });
    try {
      await runMaintenanceManager(sql, rl);
    } finally {
      rl.close();
    }
    process.exit(0);
  }

  if (args.includes("--versions")) {
    const rl = readline.createInterface({ input, output });
    try {
      await runVersionManager(rl);
    } finally {
      rl.close();
    }
    return;
  }
  if (args.includes("--set-version")) {
    const idx = args.indexOf("--set-version");
    const version = args[idx + 1] ?? "";
    if (!isValidVersion(version)) {
      console.error("❌ Usage : --set-version <x.y.z>");
      process.exit(1);
    }
    const result = await applyVersionToAll(version);
    console.log(
      `🏷️  Version ${version} appliquée à ${result.updated.length} paquet(s), ${result.unchanged.length} inchangé(s), ${result.errors.length} erreur(s).`
    );
    for (const error of result.errors) console.error(`   ${error}`);
    process.exit(result.errors.length ? 1 : 0);
  }

  // ─────────────────────────────────────────────
  // Console interactive principale
  // ─────────────────────────────────────────────
  if (args.length)
    throw new Error(
      "Commande inconnue. Utilisez --help pour voir les commandes."
    );
  const completions = [
    ...new Set([
      ...renderMenu()
        .split("\n")
        .flatMap((line) => {
          const alias = /^\s*\d+\s+.+ · (\S+)$/.exec(line)?.[1];
          return alias ? [alias] : [];
        }),
      "html",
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

  while (running) {
    const icons: Record<string, string> = {
      Quotas: "📊",
      Accès: "🔑",
      Communication: "✉️",
      Modèles: "🧠",
      Boutiques: "🛍️",
      Quizzly: "💎",
      Infrastructure: "⚙️",
    };
    console.log(
      renderMenu(filter)
        .split("\n")
        .map((line) =>
          Object.hasOwn(icons, line)
            ? `${icons[line]}  ${terminalEffects() ? c.bold + line + c.reset : line}`
            : line
        )
        .join("\n")
    );
    if (filter) console.log(`🔎 Filtre : ${filter} · / pour tout afficher`);
    const raw = (await rl.question("\nmAI admin › ")).trim().toLowerCase();
    if (raw === "quitter") break;
    if (raw === "html" || raw === "16") {
      await openAdminHtml();
      continue;
    }
    if (raw.startsWith("/")) {
      filter = raw.slice(1);
      continue;
    }
    if (["?", "aide", "help"].includes(raw)) {
      filter = "";
      continue;
    }
    const choice = resolveCommand(raw) ?? raw;
    const quota = new Map([
      ["1", "API"],
      ["2", "mAI"],
      ["3", "images"],
      ["4", "audio"],
    ]).get(choice);
    if (
      quota &&
      !isYes(
        await rl.question(
          `Réinitialiser les quotas ${quota} pour tous les utilisateurs ? (o/N) : `
        )
      )
    ) {
      console.log("Réinitialisation annulée.");
      continue;
    }

    if (choice === "1") {
      await resetApiUsage(true);
      await waitEnter(rl);
    } else if (choice === "2") {
      await resetMaiUsage(true);
      await waitEnter(rl);
    } else if (choice === "3") {
      await resetImageUsage();
      await waitEnter(rl);
    } else if (choice === "4") {
      await resetAudioUsage(true);
      await waitEnter(rl);
    } else if (choice === "5") {
      await resetAllUsage(true, rl);
      await waitEnter(rl);
    } else if (choice === "6") {
      await runSubscriptionCodeManager(rl);
    } else if (choice === "7") {
      await runCustomerAccountManager(rl);
    } else if (choice === "8") {
      await runNewsletterStudio();
      await waitEnter(rl);
    } else if (choice === "9") {
      await runNotificationManager(rl);
    } else if (choice === "10") {
      try {
        await runFormManager(sql, rl);
      } catch (error) {
        console.error(
          "❌ Erreur gestionnaire de formulaires :",
          error instanceof Error ? error.message : error
        );
      }
      await waitEnter(rl);
    } else if (choice === "11") {
      try {
        await runModelManager(sql, rl);
      } catch (error) {
        console.error(
          "❌ Catalogue indisponible. Appliquez la migration et lancez --update-models.",
          error
        );
      }
      await waitEnter(rl);
    } else if (choice === "12") {
      try {
        await runModelScheduleNow(rl);
      } catch (error) {
        console.error(
          "❌ Échec du cron de synchronisation des modèles :",
          error instanceof Error ? error.message : error
        );
      }
      await waitEnter(rl);
    } else if (choice === "13") {
      try {
        await runShopHubManager(rl);
      } catch (error) {
        console.error(
          "❌ Erreur gestionnaire des boutiques :",
          error instanceof Error ? error.message : error
        );
      }
      await waitEnter(rl);
    } else if (choice === "17") {
      try {
        await runBlackworldShopManager(rl);
      } catch (error) {
        console.error(
          "❌ Erreur boutique BlackWorld :",
          error instanceof Error ? error.message : error
        );
      }
      await waitEnter(rl);
    } else if (choice === "18") {
      try {
        await runVersionManager(rl);
      } catch (error) {
        console.error(
          "❌ Erreur gestionnaire de versions :",
          error instanceof Error ? error.message : error
        );
      }
      await waitEnter(rl);
    } else if (choice === "14") {
      try {
        await runQuizzlyCreditManager(rl);
      } catch (error) {
        console.error(
          "❌ Erreur crédit Quizzly :",
          error instanceof Error ? error.message : error
        );
      }
      await waitEnter(rl);
    } else if (choice === "15") {
      try {
        await runMaintenanceManager(sql, rl);
      } catch (error) {
        console.error(
          "❌ Erreur gestionnaire de maintenance :",
          error instanceof Error ? error.message : error
        );
      }
      await waitEnter(rl);
    } else if (choice === "0" || isBackOrCancel(choice)) {
      running = false;
      console.log(
        `\n${c.dim}👋 Fermeture de la console d'administration mAI. À bientôt !${c.reset}\n`
      );
    } else {
      console.log(` ${c.red}⚠️  Choix invalide : « ${raw} ».${c.reset}`);
    }
  }

  rl.close();
}

// Exécution si appelé directement
if (
  import.meta.url === `file://${process.argv[1]}` ||
  process.argv[1]?.endsWith("admin.ts")
) {
  runAdminCli().catch((err) => {
    console.error("❌ Erreur fatale :", err?.message || err);
    process.exit(1);
  });
}
