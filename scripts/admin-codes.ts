import crypto from "node:crypto";
import { stdin as input, stdout as output } from "node:process";
import * as readline from "node:readline/promises";
import {
  badgeStatus,
  badgeTier,
  c,
  isBackOrCancel,
  isYes,
  sql,
} from "./admin-shared.ts";

export async function initSubscriptionTables() {
  await sql`
    CREATE TABLE IF NOT EXISTS subscription_codes (
      id SERIAL PRIMARY KEY,
      code VARCHAR(50) UNIQUE NOT NULL,
      tier VARCHAR(20) NOT NULL CHECK (tier IN ('Plus', 'Pro', 'Max')),
      max_uses INTEGER NOT NULL DEFAULT 1,
      uses_count INTEGER NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      expires_at TIMESTAMP WITH TIME ZONE NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS subscription_code_redemptions (
      id SERIAL PRIMARY KEY,
      code_id INTEGER REFERENCES subscription_codes(id) ON DELETE CASCADE,
      user_id VARCHAR(100) NOT NULL,
      redeemed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      code_label VARCHAR(50),
      CONSTRAINT uq_user_code UNIQUE(code_id, user_id)
    );
  `;

  // Tables créées AVANT la migration 0111 : `CREATE TABLE IF NOT EXISTS`
  // n'ajoute ni colonne ni contrainte à une table existante. Sans ces
  // réparations, l'insertion du rachat AVANT le compteur n'aurait aucun moyen
  // de détecter un doublon concurrent.
  await sql`
    ALTER TABLE subscription_code_redemptions
      ADD COLUMN IF NOT EXISTS code_label VARCHAR(50);
  `;
  await sql`
    DO $$
    BEGIN
      ALTER TABLE subscription_code_redemptions
        ADD CONSTRAINT uq_user_code UNIQUE (code_id, user_id);
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN duplicate_table THEN NULL;
    END $$;
  `;
  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_redemption_code_label_user
      ON subscription_code_redemptions (code_label, user_id)
      WHERE code_id IS NULL AND code_label IS NOT NULL;
  `;
}

export function generateRandomCode(tier: string): string {
  const randomChars = crypto
    .randomBytes(4)
    .toString("hex")
    .toUpperCase()
    .slice(0, 6);
  return `MAI-${tier.toUpperCase()}-${randomChars}`;
}

function renderCodesTable(codes: any[]) {
  if (codes.length === 0) {
    console.log(
      `\n${c.brightYellow}ℹ️  Aucun code d'abonnement trouvé en base de données.${c.reset}\n`
    );
    return;
  }

  const activeCount = codes.filter((c) => c.is_active).length;
  console.log(
    `\n${c.bold}📊 Total : ${codes.length} code(s) (🟢 ${activeCount} actif(s), 🔴 ${codes.length - activeCount} inactif(s))${c.reset}`
  );
  console.log(`${"═".repeat(102)}`);
  console.log(
    `║ ${"ID".padEnd(4)} ║ ${"CODE".padEnd(24)} ║ ${"FORFAIT".padEnd(10)} ║ ${"USAGES".padEnd(
      12
    )} ║ ${"STATUT".padEnd(12)} ║ ${"EXPIRATION".padEnd(20)} ║`
  );
  console.log("═".repeat(102));

  for (const item of codes) {
    const id = String(item.id).padEnd(4);
    const code = String(item.code).padEnd(24);
    const tier = (
      item.tier === "Max"
        ? "👑 Max"
        : item.tier === "Pro"
          ? "💎 Pro"
          : "⭐ Plus"
    ).padEnd(10);

    const isExhausted = item.uses_count >= item.max_uses;
    const uses =
      `${item.uses_count}/${item.max_uses}${isExhausted ? " ⚠️" : ""}`.padEnd(
        12
      );
    const status = (item.is_active ? "🟢 Actif" : "🔴 Inactif").padEnd(12);
    const exp = item.expires_at
      ? new Date(item.expires_at).toLocaleDateString("fr-FR")
      : "♾️  Illimitée";
    const expiration = exp.padEnd(20);

    console.log(
      `║ ${id} ║ ${code} ║ ${tier} ║ ${uses} ║ ${status} ║ ${expiration} ║`
    );
  }
  console.log(`${"═".repeat(102)}\n`);
}

async function handleCreateCode(rl: readline.Interface) {
  console.log(
    `\n${c.bold}➕ CRÉATION D'UN NOUVEAU CODE D'ABONNEMENT${c.reset}`
  );
  console.log(
    `${c.dim}(💡 Tapez 'r' à tout moment pour annuler et revenir)${c.reset}\n`
  );

  console.log("⭐ Choisissez le forfait à débloquer :");
  console.log("  [1] ⭐ Plus");
  console.log("  [2] 💎 Pro (défaut)");
  console.log("  [3] 👑 Max");
  const tierChoice = (
    await rl.question(" 👉 Votre choix [1-3] (défaut: 2 - Pro) : ")
  ).trim();

  if (isBackOrCancel(tierChoice)) {
    console.log(`\n${c.dim}↩️  Création de code annulée.${c.reset}`);
    return;
  }

  let tier: "Plus" | "Pro" | "Max" = "Pro";
  if (tierChoice === "1") {
    tier = "Plus";
  } else if (tierChoice === "3") {
    tier = "Max";
  }

  console.log("\n🪄 Mode de génération du code :");
  console.log(`  [1] 🤖 Automatique (ex: MAI-${tier.toUpperCase()}-XXXXXX)`);
  console.log("  [2] ✍️  Saisie manuelle personnalisée");
  const modeChoice = (
    await rl.question(" 👉 Votre choix [1-2] (défaut: 1) : ")
  ).trim();

  if (isBackOrCancel(modeChoice)) {
    console.log(`\n${c.dim}↩️  Création de code annulée.${c.reset}`);
    return;
  }

  let finalCode = "";
  if (modeChoice === "2") {
    while (!finalCode) {
      const custom = (
        await rl.question(
          " 🔤 Entrez votre code personnalisé (min 3 caractères) : "
        )
      )
        .trim()
        .toUpperCase();

      if (isBackOrCancel(custom)) {
        console.log(`\n${c.dim}↩️  Création de code annulée.${c.reset}`);
        return;
      }

      if (custom.length >= 3) {
        finalCode = custom;
      } else {
        console.log(" ⚠️  Le code doit comporter au moins 3 caractères.");
      }
    }
  } else {
    finalCode = generateRandomCode(tier);
  }

  const usesInput = (
    await rl.question(" 📊 Nombre maximal d'utilisations (défaut: 1) : ")
  ).trim();

  if (isBackOrCancel(usesInput)) {
    console.log(`\n${c.dim}↩️  Création de code annulée.${c.reset}`);
    return;
  }

  const maxUses =
    Number.parseInt(usesInput, 10) > 0 ? Number.parseInt(usesInput, 10) : 1;

  const daysInput = (
    await rl.question(
      " ⏳ Durée de validité en jours (laisser vide pour illimité) : "
    )
  ).trim();

  if (isBackOrCancel(daysInput)) {
    console.log(`\n${c.dim}↩️  Création de code annulée.${c.reset}`);
    return;
  }

  const expiresInDays =
    Number.parseInt(daysInput, 10) > 0 ? Number.parseInt(daysInput, 10) : null;

  let expiresAt: Date | null = null;
  if (expiresInDays) {
    expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + expiresInDays);
  }

  try {
    const result = await sql`
      INSERT INTO subscription_codes (code, tier, max_uses, uses_count, is_active, expires_at)
      VALUES (${finalCode}, ${tier}, ${maxUses}, 0, TRUE, ${expiresAt})
      RETURNING *;
    `;

    const item = result[0];
    console.log(
      `\n${c.brightGreen}${c.bold}✨ CODE D'ABONNEMENT CRÉÉ ET ENREGISTRÉ AVEC SUCCÈS ! 🎉${c.reset}`
    );
    console.log(
      `  🏷️  Code         : ${c.brightGreen}${c.bold}${item.code}${c.reset}`
    );
    console.log(`  ⭐ Forfait      : ${badgeTier(item.tier)}`);
    console.log(`  📊 Utilisations : 0 / ${item.max_uses}`);
    console.log(
      `  ⏳ Expiration   : ${
        item.expires_at
          ? new Date(item.expires_at).toLocaleString("fr-FR")
          : "♾️  Illimitée"
      }\n`
    );
  } catch (err: any) {
    console.error("❌ Erreur lors de la création :", err.message || err);
  }
}

async function handleListCodes() {
  console.log(`\n${c.bold}📋 LISTE DES CODES D'ABONNEMENT mAI${c.reset}`);
  const codes =
    await sql`SELECT * FROM subscription_codes ORDER BY created_at DESC;`;
  renderCodesTable(codes);
}

async function handleToggleCode(rl: readline.Interface) {
  console.log(
    `\n${c.bold}🔄 ACTIVER / DÉSACTIVER UN CODE D'ABONNEMENT${c.reset}`
  );
  console.log(`${c.dim}(💡 Tapez 'r' pour annuler)${c.reset}`);
  const search = (
    await rl.question(" 🔍 Entrez le Code ou l'ID à basculer : ")
  ).trim();

  if (!search || isBackOrCancel(search)) {
    console.log(`\n${c.dim}↩️  Action annulée.${c.reset}`);
    return;
  }

  const found = await sql`
    SELECT * FROM subscription_codes
    WHERE code ILIKE ${search} OR id::text = ${search}
    LIMIT 1;
  `;

  if (found.length === 0) {
    console.log(` ${c.red}✖️  Aucun code correspondant trouvé.${c.reset}`);
    return;
  }

  const current = found[0];
  const newStatus = !current.is_active;

  await sql`
    UPDATE subscription_codes
    SET is_active = ${newStatus}
    WHERE id = ${current.id};
  `;

  console.log(
    `\n${c.brightGreen}✅ Statut du code ${c.bold}${current.code}${c.reset} mis à jour : ${
      newStatus ? "🟢 ACTIF" : "🔴 INACTIF"
    }\n`
  );
}

async function handleEditCode(rl: readline.Interface) {
  console.log(`\n${c.bold}✏️  MODIFIER UN CODE D'ABONNEMENT${c.reset}`);
  console.log(`${c.dim}(💡 Tapez 'r' pour annuler)${c.reset}`);
  const search = (
    await rl.question(" 🔍 Entrez le Code ou l'ID à modifier : ")
  ).trim();

  if (!search || isBackOrCancel(search)) {
    console.log(`\n${c.dim}↩️  Modification annulée.${c.reset}`);
    return;
  }

  const found = await sql`
    SELECT * FROM subscription_codes
    WHERE code ILIKE ${search} OR id::text = ${search}
    LIMIT 1;
  `;

  if (found.length === 0) {
    console.log(` ${c.red}✖️  Aucun code trouvé.${c.reset}`);
    return;
  }

  const current = found[0];
  console.log(
    `\n🏷️  Code actuel : ${c.brightGreen}${current.code}${c.reset} (Forfait: ${current.tier}, Max: ${current.max_uses}, Statut: ${current.is_active ? "Actif" : "Inactif"})`
  );

  // 1. Modifier le libellé du code
  const codeInput = (
    await rl.question(
      ` 🔤 Nouveau code (laisser vide pour conserver '${current.code}') : `
    )
  ).trim();
  if (isBackOrCancel(codeInput)) {
    console.log(`\n${c.dim}↩️  Modification annulée.${c.reset}`);
    return;
  }
  const newCode = codeInput ? codeInput.toUpperCase() : current.code;

  // 2. Modifier le forfait
  console.log(
    `\n⭐ Modifier le forfait (actuel: ${current.tier}, laisser vide pour conserver) :`
  );
  console.log("  [1] ⭐ Plus | [2] 💎 Pro | [3] 👑 Max");
  const tierInput = (await rl.question(" 👉 Choix [1-3] : ")).trim();
  if (isBackOrCancel(tierInput)) {
    console.log(`\n${c.dim}↩️  Modification annulée.${c.reset}`);
    return;
  }

  let newTier = current.tier;
  if (tierInput === "1") newTier = "Plus";
  if (tierInput === "2") newTier = "Pro";
  if (tierInput === "3") newTier = "Max";

  // 3. Modifier le quota max
  const usesInput = (
    await rl.question(
      ` 📊 Nouveau quota maximal (actuel: ${current.max_uses}, vide pour conserver) : `
    )
  ).trim();
  if (isBackOrCancel(usesInput)) {
    console.log(`\n${c.dim}↩️  Modification annulée.${c.reset}`);
    return;
  }

  const newMaxUses =
    Number.parseInt(usesInput, 10) > 0
      ? Number.parseInt(usesInput, 10)
      : current.max_uses;

  // 4. Modifier le statut actif
  const statusInput = (
    await rl.question(
      ` 🟢 Rendre actif ? (o/n, actuel: ${current.is_active ? "Oui" : "Non"}, vide pour conserver) : `
    )
  )
    .trim()
    .toLowerCase();
  if (isBackOrCancel(statusInput)) {
    console.log(`\n${c.dim}↩️  Modification annulée.${c.reset}`);
    return;
  }

  let newActive = current.is_active;
  if (statusInput === "o" || statusInput === "oui" || statusInput === "y") {
    newActive = true;
  } else if (statusInput === "n" || statusInput === "non") {
    newActive = false;
  }

  // 5. Expiration
  console.log(
    ` ⏳ Expiration actuelle : ${current.expires_at ? new Date(current.expires_at).toLocaleString("fr-FR") : "Illimitée"}`
  );
  const expInput = (
    await rl.question(
      " ⏳ Nouvelle validité en jours ('0' pour illimitée, vide pour conserver) : "
    )
  ).trim();
  if (isBackOrCancel(expInput)) {
    console.log(`\n${c.dim}↩️  Modification annulée.${c.reset}`);
    return;
  }

  let newExpiresAt = current.expires_at;
  if (expInput === "0") {
    newExpiresAt = null;
  } else if (Number.parseInt(expInput, 10) > 0) {
    const d = new Date();
    d.setDate(d.getDate() + Number.parseInt(expInput, 10));
    newExpiresAt = d;
  }

  // Récapitulatif et confirmation
  console.log(`\n${c.bold}📝 RÉCAPITULATIF DES MODIFICATIONS :${c.reset}`);
  console.log(`  • Code     : ${newCode}`);
  console.log(`  • Forfait  : ${badgeTier(newTier)}`);
  console.log(`  • Max uses : ${newMaxUses}`);
  console.log(`  • Statut   : ${badgeStatus(newActive)}`);
  console.log(
    `  • Expire   : ${newExpiresAt ? new Date(newExpiresAt).toLocaleDateString("fr-FR") : "♾️  Illimitée"}`
  );

  const confirm = (
    await rl.question("\n❓ Confirmer la mise à jour ? (O/n) : ")
  ).trim();

  if (confirm && !isYes(confirm)) {
    console.log(`\n${c.dim}↩️  Modification annulée.${c.reset}\n`);
    return;
  }

  await sql`
    UPDATE subscription_codes
    SET code = ${newCode},
        tier = ${newTier},
        max_uses = ${newMaxUses},
        is_active = ${newActive},
        expires_at = ${newExpiresAt}
    WHERE id = ${current.id};
  `;

  console.log(
    `\n${c.brightGreen}✅ Code ${c.bold}${newCode}${c.reset} mis à jour avec succès !\n`
  );
}

async function handleDeleteCode(rl: readline.Interface) {
  console.log(`\n${c.bold}🗑️  SUPPRESSION D'UN CODE D'ABONNEMENT${c.reset}`);
  console.log(`${c.dim}(💡 Tapez 'r' pour annuler)${c.reset}`);
  const search = (
    await rl.question(" 🔍 Entrez le Code ou l'ID du code à supprimer : ")
  ).trim();

  if (!search || isBackOrCancel(search)) {
    console.log(`\n${c.dim}↩️  Suppression annulée.${c.reset}`);
    return;
  }

  const found = await sql`
    SELECT * FROM subscription_codes
    WHERE code ILIKE ${search} OR id::text = ${search}
    LIMIT 1;
  `;

  if (found.length === 0) {
    console.log(` ${c.red}✖️  Aucun code trouvé.${c.reset}`);
    return;
  }

  const current = found[0];
  const confirm = (
    await rl.question(
      ` ⚠️  Êtes-vous sûr de vouloir supprimer définitivement le code "${current.code}" ? (o/N) : `
    )
  )
    .trim()
    .toLowerCase();

  if (isYes(confirm)) {
    await sql`DELETE FROM subscription_codes WHERE id = ${current.id};`;
    console.log(
      `\n${c.brightGreen}🗑️  Le code ${current.code} a été supprimé définitivement.${c.reset}\n`
    );
  } else {
    console.log(`\n${c.dim}↩️  Suppression annulée.${c.reset}\n`);
  }
}

export async function runSubscriptionCodeManager(
  parentRl?: readline.Interface
) {
  await initSubscriptionTables();
  const rl = parentRl ?? readline.createInterface({ input, output });

  console.log("\n=======================================================");
  console.log(" 🏷️  GESTIONNAIRE INTERACTIF DES CODES D'ABONNEMENT mAI");
  console.log("=======================================================");

  let running = true;
  while (running) {
    console.log(`\n${c.bold}--- MENU DES CODES D'ABONNEMENT ---${c.reset}`);
    console.log(
      "  [1] ➕ Créer un nouveau code d'abonnement      (raccourci: 'c' ou '+')"
    );
    console.log(
      "  [2] 📋 Lister tous les codes (actifs/inactifs) (raccourci: 'l')"
    );
    console.log(
      "  [3] 🔄 Activer / Désactiver un code           (raccourci: 't' ou 'a')"
    );
    console.log(
      "  [4] ✏️  Modifier un code existant             (raccourci: 'm' ou 'e')"
    );
    console.log(
      "  [5] 🗑️  Supprimer un code                     (raccourci: 'd' ou 'del')"
    );
    console.log(
      "  [0] ↩️  Retour au menu principal              (raccourci: 'r', 'q', 'exit')"
    );

    const rawChoice = (
      await rl.question(`\n ${c.brightYellow}👉 Votre choix [0-5] : ${c.reset}`)
    ).trim();
    const choice = rawChoice.toLowerCase();

    if (choice === "1" || choice === "c" || choice === "+") {
      await handleCreateCode(rl);
    } else if (choice === "2" || choice === "l") {
      await handleListCodes();
    } else if (choice === "3" || choice === "t" || choice === "a") {
      await handleToggleCode(rl);
    } else if (choice === "4" || choice === "m" || choice === "e") {
      await handleEditCode(rl);
    } else if (choice === "5" || choice === "d" || choice === "del") {
      await handleDeleteCode(rl);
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
// 6. GESTION DES COMPTES CLIENTS
// ─────────────────────────────────────────────
