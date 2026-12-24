import { stdin as input, stdout as output } from "node:process";
import * as readline from "node:readline/promises";
import { getRedisClient } from "../lib/cache/redis-client.ts";
import {
  badgeBlocked,
  badgeTier,
  c,
  isBackOrCancel,
  isYes,
  sql,
} from "./admin-shared.ts";

async function syncRedisAccountStateFromCli(
  userId: string | number,
  state: { blocked: boolean; tokenVersion: number } | { missing: true },
  revokeUser = false
) {
  if (!process.env.REDIS_URL?.trim()) return;
  try {
    const redis = await getRedisClient();
    if (!redis || redis.isReady === false) return;
    const key = String(userId).trim().toLowerCase();
    if (!key) return;
    const isMissing = "missing" in state && state.missing === true;
    await redis.set(
      `auth:account-state:${key}`,
      JSON.stringify({ ...state, updatedAt: Date.now() }),
      { EX: isMissing ? 300 : 30 * 24 * 60 * 60 }
    );
    if (revokeUser) {
      await redis.set(`auth:revoked-user:${key}`, String(Date.now()), {
        EX: 30 * 24 * 60 * 60,
      });
    }
  } catch {
    // Non bloquant en CLI si Redis local est absent.
  }
}

async function invalidateTierCacheFromCli(userId: string | number) {
  if (!process.env.REDIS_URL?.trim()) return;
  try {
    const redis = await getRedisClient();
    if (!redis || redis.isReady === false) return;
    const key = String(userId).trim().toLowerCase();
    if (!key) return;
    await redis.set(`tier:invalidated:${key}`, String(Date.now()), {
      EX: 65,
    });
  } catch {
    // Non bloquant en CLI si Redis local est absent.
  }
}

export async function initCustomersTable() {
  try {
    await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_blocked BOOLEAN DEFAULT FALSE;`;
  } catch (err: any) {
    console.error(
      "ℹ️  Note lors de la vérification de la colonne is_blocked dans users:",
      err.message || err
    );
  }
}

function renderCustomersTable(customers: any[]) {
  if (customers.length === 0) {
    console.log(
      `\n${c.brightYellow}ℹ️  Aucun compte client trouvé.${c.reset}\n`
    );
    return;
  }

  const blockedCount = customers.filter((u) => u.is_blocked).length;
  console.log(
    `\n${c.bold}📊 ${customers.length} client(s) affiché(s) (🟢 ${customers.length - blockedCount} actif(s), ⛔ ${blockedCount} bloqué(s))${c.reset}`
  );
  console.log(`${"═".repeat(116)}`);
  console.log(
    `║ ${"ID/UUID".padEnd(36)} ║ ${"PSEUDO".padEnd(20)} ║ ${"EMAIL".padEnd(25)} ║ ${"FORFAIT".padEnd(
      10
    )} ║ ${"STATUT".padEnd(12)} ║`
  );
  console.log("═".repeat(116));

  for (const user of customers) {
    const id = String(user.id || "").padEnd(36);
    const username = String(user.username || "").padEnd(20);
    const email = String(user.email || "").padEnd(25);
    const tier = (
      user.tier === "Max"
        ? "👑 Max"
        : user.tier === "Pro"
          ? "💎 Pro"
          : user.tier === "Plus"
            ? "⭐ Plus"
            : "🌱 Free"
    ).padEnd(10);
    const status = (user.is_blocked ? "⛔ Bloqué" : "🟢 Actif").padEnd(12);

    console.log(`║ ${id} ║ ${username} ║ ${email} ║ ${tier} ║ ${status} ║`);
  }
  console.log(`${"═".repeat(116)}\n`);
}

async function handleListCustomers(rl: readline.Interface) {
  console.log(`\n${c.bold}📋 LISTE DES COMPTES CLIENTS mAI${c.reset}`);
  const limitInput = (
    await rl.question(
      " 🔢 Nombre maximal de clients à afficher (défaut: 50) : "
    )
  ).trim();

  const limit =
    Number.parseInt(limitInput, 10) > 0 ? Number.parseInt(limitInput, 10) : 50;

  try {
    const customers = await sql`
      SELECT id, username, email, tier, is_blocked
      FROM users
      ORDER BY created_at DESC
      LIMIT ${limit};
    `;
    renderCustomersTable(customers);
  } catch (err: any) {
    console.error(
      "❌ Erreur lors de la récupération des clients :",
      err.message || err
    );
  }
}

async function handleSearchCustomer(rl: readline.Interface) {
  console.log(`\n${c.bold}🔍 RECHERCHE DE CLIENTS${c.reset}`);
  console.log(`${c.dim}(💡 Tapez 'r' pour annuler)${c.reset}`);

  const query = (
    await rl.question(" 🔎 Entrez un mot-clé (pseudo, email ou UUID) : ")
  ).trim();

  if (!query || isBackOrCancel(query)) {
    console.log(`\n${c.dim}↩️  Recherche annulée.${c.reset}`);
    return;
  }

  try {
    const term = `%${query}%`;
    const results = await sql`
      SELECT id, username, email, tier, is_blocked
      FROM users
      WHERE email ILIKE ${term} OR username ILIKE ${term} OR id::text ILIKE ${term}
      ORDER BY created_at DESC
      LIMIT 25;
    `;

    if (results.length === 0) {
      console.log(
        `\n${c.brightYellow}ℹ️  Aucun client trouvé pour « ${query} ».${c.reset}\n`
      );
      return;
    }

    renderCustomersTable(results);
  } catch (err: any) {
    console.error("❌ Erreur lors de la recherche :", err.message || err);
  }
}

async function handleViewCustomerDetails(rl: readline.Interface) {
  console.log(`\n${c.bold}👤 FICHE DÉTAILLÉE D'UN COMPTE CLIENT${c.reset}`);
  console.log(`${c.dim}(💡 Tapez 'r' pour annuler)${c.reset}`);

  const search = (
    await rl.question(" 🔎 Entrez le Pseudo, Email ou UUID du client : ")
  ).trim();

  if (!search || isBackOrCancel(search)) {
    console.log(`\n${c.dim}↩️  Consultation annulée.${c.reset}`);
    return;
  }

  try {
    const users = await sql`
      SELECT id, username, email, tier, is_blocked, notify_limits, created_at
      FROM users
      WHERE email ILIKE ${search} OR username ILIKE ${search} OR id::text = ${search}
      LIMIT 1;
    `;

    if (users.length === 0) {
      console.log(` ${c.red}✖️  Client introuvable.${c.reset}`);
      return;
    }

    const u = users[0];

    // Récupération des statistiques annexes
    const [keysCount] = (await sql`
      SELECT COUNT(*)::int AS count FROM mprojects_api_keys
      WHERE user_id = ${u.id}::text OR user_id = ${u.username} OR user_id = ${u.email};
    `) as any[];

    const [weeklyTokens] = (await sql`
      SELECT tokens_used FROM weekly_usage WHERE user_id = ${u.id}::text LIMIT 1;
    `) as any[];

    const [weeklyAudio] = (await sql`
      SELECT tokens_used, requests_count FROM weekly_speech_usage WHERE user_id = ${u.id}::text LIMIT 1;
    `) as any[];

    console.log(`\n${"═".repeat(68)}`);
    console.log(
      `║ ${c.bold}👤 FICHE PROFIL CLIENT : ${u.username} (${u.email})${c.reset}`
    );
    console.log("═".repeat(68));
    console.log(`  🆔 Identifiant UUID : ${u.id}`);
    console.log(`  ⭐ Forfait actuel   : ${badgeTier(u.tier)}`);
    console.log(`  🛡️  Statut du compte : ${badgeBlocked(u.is_blocked)}`);
    console.log(
      `  🔔 Notif de Quota   : ${u.notify_limits ? "🟢 Activées" : "⚪ Désactivées"}`
    );
    console.log(
      `  🔑 Clés d'API       : ${keysCount?.count ?? 0} clé(s) générée(s)`
    );
    console.log(
      `  🧠 Tokens mAI hebdo : ${weeklyTokens?.tokens_used ?? 0} tokens utilisés`
    );
    console.log(
      `  🎙️  Quotas audio     : ${weeklyAudio?.tokens_used ?? 0} tokens (${weeklyAudio?.requests_count ?? 0} requête(s))`
    );
    console.log(
      `  📅 Date de création : ${
        u.created_at
          ? new Date(u.created_at).toLocaleString("fr-FR")
          : "Non renseignée"
      }`
    );
    console.log(`${"═".repeat(68)}\n`);
  } catch (err: any) {
    console.error(
      "❌ Erreur lors de la lecture de la fiche :",
      err.message || err
    );
  }
}

async function handleEditCustomerTier(rl: readline.Interface) {
  console.log(`\n${c.bold}⭐ MODIFIER LE FORFAIT (TIER) D'UN CLIENT${c.reset}`);
  console.log(`${c.dim}(💡 Tapez 'r' pour annuler)${c.reset}`);

  const search = (
    await rl.question(" 🔎 Entrez le Pseudo, Email ou UUID du client : ")
  ).trim();

  if (!search || isBackOrCancel(search)) {
    console.log(`\n${c.dim}↩️  Modification annulée.${c.reset}`);
    return;
  }

  try {
    const users = await sql`
      SELECT id, username, email, tier FROM users
      WHERE email ILIKE ${search} OR username ILIKE ${search} OR id::text = ${search}
      LIMIT 1;
    `;

    if (users.length === 0) {
      console.log(` ${c.red}✖️  Client introuvable.${c.reset}`);
      return;
    }

    const u = users[0];
    console.log(
      `\n👤 Client : ${c.bold}${u.username}${c.reset} (${u.email}) — Forfait actuel : ${badgeTier(u.tier)}`
    );

    console.log("\n⭐ Choisissez le nouveau forfait :");
    console.log("  [0] 🌱 Free");
    console.log("  [1] ⭐ Plus");
    console.log("  [2] 💎 Pro");
    console.log("  [3] 👑 Max");
    const tierChoice = (await rl.question(" 👉 Votre choix [0-3] : ")).trim();

    if (isBackOrCancel(tierChoice)) {
      console.log(`\n${c.dim}↩️  Modification annulée.${c.reset}`);
      return;
    }

    let newTier = u.tier;
    if (tierChoice === "0") newTier = "Free";
    else if (tierChoice === "1") newTier = "Plus";
    else if (tierChoice === "2") newTier = "Pro";
    else if (tierChoice === "3") newTier = "Max";
    else {
      console.log(` ${c.red}⚠️  Choix invalide.${c.reset}`);
      return;
    }

    // R-08c : incrémente atomiquement `token_version`, synchronise les clés API
    // et invalide les caches Redis (`auth:account-state` + `tier:invalidated`)
    // pour qu'une rétrogradation prenne effet immédiatement sur toutes les instances.
    const updatedRows = await sql`
      UPDATE users
      SET tier = ${newTier},
          token_version = COALESCE(token_version, 0) + 1
      WHERE id = ${u.id}
      RETURNING COALESCE(token_version, 1) AS token_version, COALESCE(is_blocked, FALSE) AS is_blocked;
    `;
    await sql`
      UPDATE mprojects_api_keys SET plan = ${newTier} WHERE user_id = ${u.id}::text;
    `.catch(() => {});
    const updatedRow = updatedRows[0] as
      | { is_blocked?: boolean; token_version?: number }
      | undefined;
    await syncRedisAccountStateFromCli(u.id, {
      blocked: Boolean(updatedRow?.is_blocked),
      tokenVersion: Number(updatedRow?.token_version ?? 1),
    });
    await invalidateTierCacheFromCli(u.id);

    console.log(
      `\n${c.brightGreen}✅ Le forfait de ${c.bold}${u.username}${c.reset} a été mis à jour avec succès vers : ${badgeTier(newTier)} ! 🎉\n`
    );
  } catch (err: any) {
    console.error(
      "❌ Erreur lors de la modification du forfait :",
      err.message || err
    );
  }
}

async function handleToggleBlockCustomer(rl: readline.Interface) {
  console.log(`\n${c.bold}🔒 BLOQUER / DÉBLOQUER UN COMPTE CLIENT${c.reset}`);
  console.log(`${c.dim}(💡 Tapez 'r' pour annuler)${c.reset}`);
  const search = (
    await rl.question(
      " 🔎 Entrez l'E-mail, le Pseudo ou l'UUID du client à bloquer/débloquer : "
    )
  ).trim();

  if (!search || isBackOrCancel(search)) {
    console.log(`\n${c.dim}↩️  Action annulée.${c.reset}`);
    return;
  }

  try {
    const found = await sql`
      SELECT id, username, email, is_blocked FROM users
      WHERE email ILIKE ${search} OR username ILIKE ${search} OR id::text = ${search}
      LIMIT 1;
    `;

    if (found.length === 0) {
      console.log(
        ` ${c.red}✖️  Aucun compte client correspondant trouvé.${c.reset}`
      );
      return;
    }

    const current = found[0];
    const newStatus = !current.is_blocked;

    if (newStatus) {
      const confirm = (
        await rl.question(
          ` ⚠️  Confirmer le ${c.bold}BLOCAGE${c.reset} de ${current.username} ? Toutes ses sessions actives seront détruites. (o/N) : `
        )
      ).trim();

      if (!isYes(confirm)) {
        console.log(`\n${c.dim}↩️  Blocage annulé.${c.reset}`);
        return;
      }
    }

    const updatedRows = await sql<{ token_version: number | string | null }[]>`
      UPDATE users
      SET is_blocked = ${newStatus},
          token_version = CASE
            WHEN ${newStatus}::boolean THEN COALESCE(token_version, 0) + 1
            ELSE COALESCE(token_version, 0)
          END
      WHERE id = ${current.id}
      RETURNING COALESCE(token_version, 0) AS token_version;
    `;
    const nextVersion = Number(updatedRows[0]?.token_version || 0);
    await syncRedisAccountStateFromCli(
      current.id,
      { blocked: newStatus, tokenVersion: nextVersion },
      newStatus
    );

    if (newStatus) {
      // Le blocage doit invalider les JWT DÉJÀ émis, pas seulement empêcher
      // une prochaine connexion : `token_version` est la version portée par
      // chaque jeton (`ver`), et un ancien jeton ne la reconnaît plus.
      console.log(
        `\n${c.brightGreen}✅ Le client ${c.bold}${current.username}${c.reset} (${current.email}) a été ${c.bold}⛔ BLOQUÉ${c.reset} et toutes ses sessions actives ont été révoquées.\n`
      );
    } else {
      console.log(
        `\n${c.brightGreen}✅ Le client ${c.bold}${current.username}${c.reset} (${current.email}) a été ${c.bold}🟢 DÉBLOQUÉ${c.reset}.\n`
      );
    }
  } catch (err: any) {
    console.error(
      "❌ Erreur lors de la modification du statut :",
      err.message || err
    );
  }
}

async function handleDeleteCustomer(rl: readline.Interface) {
  console.log(`\n${c.bold}🗑️  SUPPRESSION D'UN COMPTE CLIENT${c.reset}`);
  console.log(`${c.dim}(💡 Tapez 'r' pour annuler)${c.reset}`);
  const search = (
    await rl.question(
      " 🔎 Entrez l'E-mail, le Pseudo ou l'UUID du client à supprimer : "
    )
  ).trim();

  if (!search || isBackOrCancel(search)) {
    console.log(`\n${c.dim}↩️  Suppression annulée.${c.reset}`);
    return;
  }

  try {
    const found = await sql`
      SELECT id, username, email FROM users
      WHERE email ILIKE ${search} OR username ILIKE ${search} OR id::text = ${search}
      LIMIT 1;
    `;

    if (found.length === 0) {
      console.log(
        ` ${c.red}✖️  Aucun compte client correspondant trouvé.${c.reset}`
      );
      return;
    }

    const current = found[0];
    console.log(
      `\n${c.brightRed}${c.bold}🚨 ATTENTION : ACTION DESTRUCTIVE ET IRRÉVERSIBLE !${c.reset}`
    );
    console.log(
      `Vous allez supprimer le compte de : ${current.username} (${current.email})`
    );
    console.log("Seront supprimés : clés API, quotas et profil.");

    const confirm = (
      await rl.question(
        `\n❓ Tapez 'OUI' pour confirmer la suppression définitive : `
      )
    )
      .trim()
      .toUpperCase();

    if (confirm === "OUI" || confirm === "O" || confirm === "YES") {
      await sql`DELETE FROM mprojects_api_keys WHERE user_id = ${current.id}::text OR user_id = ${current.username} OR user_id = ${current.email};`;
      await sql`DELETE FROM weekly_usage WHERE user_id = ${current.id}::text;`;
      await sql`DELETE FROM weekly_speech_usage WHERE user_id = ${current.id}::text;`;
      await sql`DELETE FROM users WHERE id = ${current.id};`;
      await syncRedisAccountStateFromCli(current.id, { missing: true }, true);

      console.log(
        `\n${c.brightGreen}🗑️  Le compte de ${current.username} (${current.email}) a été supprimé définitivement.${c.reset}\n`
      );
    } else {
      console.log(`\n${c.dim}↩️  Suppression annulée.${c.reset}\n`);
    }
  } catch (err: any) {
    console.error("❌ Erreur lors de la suppression :", err.message || err);
  }
}

export async function runCustomerAccountManager(parentRl?: readline.Interface) {
  await initCustomersTable();
  const rl = parentRl ?? readline.createInterface({ input, output });

  console.log("\n=======================================================");
  console.log(" 👥 GESTIONNAIRE INTERACTIF DES COMPTES CLIENTS mAI");
  console.log("=======================================================");

  let running = true;
  while (running) {
    console.log(`\n${c.bold}--- MENU DES COMPTES CLIENTS ---${c.reset}`);
    console.log(
      "  [1] 📋 Lister les comptes clients                (raccourci: 'l')"
    );
    console.log(
      "  [2] 🔍 Rechercher un client                      (raccourci: 's')"
    );
    console.log(
      "  [3] 👤 Consulter la fiche complète d'un client   (raccourci: 'v' ou 'f')"
    );
    console.log(
      "  [4] ⭐ Modifier le forfait (Tier) d'un client    (raccourci: 'm' ou 't')"
    );
    console.log(
      "  [5] 🔒 Bloquer / Débloquer un compte             (raccourci: 'b')"
    );
    console.log(
      "  [6] 🗑️  Supprimer un compte client               (raccourci: 'd' ou 'del')"
    );
    console.log(
      "  [0] ↩️  Retour au menu principal                 (raccourci: 'r', 'q', 'exit')"
    );

    const rawChoice = (
      await rl.question(`\n ${c.brightYellow}👉 Votre choix [0-6] : ${c.reset}`)
    ).trim();
    const choice = rawChoice.toLowerCase();

    if (choice === "1" || choice === "l") {
      await handleListCustomers(rl);
    } else if (choice === "2" || choice === "s") {
      await handleSearchCustomer(rl);
    } else if (choice === "3" || choice === "v" || choice === "f") {
      await handleViewCustomerDetails(rl);
    } else if (choice === "4" || choice === "m" || choice === "t") {
      await handleEditCustomerTier(rl);
    } else if (choice === "5" || choice === "b") {
      await handleToggleBlockCustomer(rl);
    } else if (choice === "6" || choice === "d" || choice === "del") {
      await handleDeleteCustomer(rl);
    } else if (choice === "0" || isBackOrCancel(choice)) {
      running = false;
      console.log(`\n${c.dim}↩️  Retour au menu principal.${c.reset}`);
    } else {
      console.log(` ${c.red}⚠️  Option invalide.${c.reset}`);
    }
  }

  if (!parentRl) {
    rl.close();
  }
}

// ─────────────────────────────────────────────
// 7. GESTIONNAIRE DE NOTIFICATIONS ACTUALITÉS
// ─────────────────────────────────────────────
