import type * as readline from "node:readline/promises";
import {
  currentPassMonthKey,
  formatPassMonthLabel,
  isValidPassMonthKey,
  PASS_TIER_COST_BW,
  PASS_TOTAL_TIERS,
} from "../lib/blackline/pass-catalog.ts";
import { runQuizzlyShopManager } from "./admin-quizzly.ts";
import { c, isBackOrCancel, sql } from "./admin-shared.ts";

const BLACKWORLD_SHOP_KINDS = [
  { label: "Arme tactique", rarity: "ARSENAL", value: "weapon" },
  {
    label: "Véhicule personnel (voiture / moto)",
    rarity: "GARAGE",
    value: "vehicle",
  },
  { label: "Skin d'arme", rarity: "SKIN ARME", value: "skin" },
  { label: "Tenue civile ou d'opérateur", rarity: "TENUE", value: "outfit" },
  { label: "Effet de tir", rarity: "SIGNATURE", value: "shot" },
  { label: "Effet d'élimination", rarity: "SIGNATURE", value: "kill" },
  { label: "Boost / Équipement BlackWorld", rarity: "BOOST", value: "boost" },
] as const;

const PASS_REWARD_KINDS = [
  { label: "Crédits BW (ex. 250)", value: "bw" },
  { label: "Expérience XP (ex. 500)", value: "xp" },
  { label: "Skin d'arme", value: "skin" },
  { label: "Tenue", value: "outfit" },
  { label: "Véhicule personnel", value: "vehicle" },
  { label: "Arme", value: "weapon" },
  { label: "Pack équipement terrain", value: "gear" },
] as const;

const PASS_BOOST_KINDS = [
  { defaultVal: 25, label: "Multiplicateur BW (+%)", value: "bw_mult" },
  { defaultVal: 30, label: "Multiplicateur XP (+%)", value: "xp_mult" },
  { defaultVal: 20, label: "Endurance & sprint (+%)", value: "stamina" },
  { defaultVal: 25, label: "Armure Kevlar (+pts)", value: "armor" },
  {
    defaultVal: 25,
    label: "Résistance véhicule (+%)",
    value: "vehicle_durability",
  },
] as const;

export function slugBlackworld(valeur: string): string {
  return valeur
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

async function listerArticlesBlackworld() {
  const rows = (await sql`
    SELECT "id", "kind", "target", "name", "subtitle", "price", "rarity", "source"
    FROM "BlackworldShopItem"
    WHERE "isActive" = true
    ORDER BY "kind" ASC, "price" ASC
  `) as unknown as {
    id: string;
    kind: string;
    name: string;
    price: number;
    rarity: string;
    source: string;
    subtitle: string;
    target: string;
  }[];

  if (rows.length === 0) {
    console.log(
      `\n ${c.dim}ℹ️  Aucun article actif dans "BlackworldShopItem".${c.reset}`
    );
    return;
  }

  console.log(
    `\n${c.bold}📋 ${rows.length} article(s) dans la boutique BlackWorld${c.reset}`
  );
  for (const r of rows) {
    console.log(
      ` ${c.brightCyan}•${c.reset} ${r.name} (${r.id}) — ${r.kind}/${r.target} · ${r.price} BW [${r.rarity}] (${r.source})`
    );
  }
}

async function ajouterArticleBlackworld(rl: readline.Interface) {
  console.log(`\n${c.bold}🛒 NOUVEL OBJET — BOUTIQUE BLACKWORLD${c.reset}`);
  console.log(`${c.dim}(💡 Tapez 'r' pour annuler)${c.reset}\n`);

  const name = (await rl.question(" 🏷️  Nom de l'objet : ")).trim();
  if (isBackOrCancel(name)) {
    console.log(`\n${c.dim}↩️  Ajout annulé.${c.reset}`);
    return;
  }
  if (name.length < 2 || name.length > 80) {
    console.log(
      ` ${c.red}✖️  Le nom doit contenir entre 2 et 80 caractères.${c.reset}`
    );
    return;
  }

  const subtitle = (
    await rl.question(" 🔖 Sous-titre (ex. Voiture · Berline GT) : ")
  ).trim();
  if (isBackOrCancel(subtitle)) {
    console.log(`\n${c.dim}↩️  Ajout annulé.${c.reset}`);
    return;
  }

  const description = (await rl.question(" 📝 Description : ")).trim();
  if (isBackOrCancel(description)) {
    console.log(`\n${c.dim}↩️  Ajout annulé.${c.reset}`);
    return;
  }
  if (description.length < 3 || description.length > 320) {
    console.log(
      ` ${c.red}✖️  La description doit contenir entre 3 et 320 caractères.${c.reset}`
    );
    return;
  }

  console.log(`\n ${c.bold}📦 Catégorie BlackWorld :${c.reset}`);
  BLACKWORLD_SHOP_KINDS.forEach((k, i) => {
    console.log(`   ${c.brightCyan}[${i + 1}]${c.reset} ${k.label}`);
  });
  const choixKind = (
    await rl.question(" 👉 Catégorie [1-7] (défaut: 7 - Boost) : ")
  ).trim();
  if (isBackOrCancel(choixKind)) {
    console.log(`\n${c.dim}↩️  Ajout annulé.${c.reset}`);
    return;
  }
  const kindDef = BLACKWORLD_SHOP_KINDS[choixKind ? Number(choixKind) - 1 : 6];
  if (!kindDef) {
    console.log(` ${c.red}✖️  Catégorie invalide.${c.reset}`);
    return;
  }

  const prixSaisi = (
    await rl.question(" 🪙 Prix en BW (défaut: 250) : ")
  ).trim();
  if (prixSaisi !== "0" && isBackOrCancel(prixSaisi)) {
    console.log(`\n${c.dim}↩️  Ajout annulé.${c.reset}`);
    return;
  }
  const price = prixSaisi ? Number(prixSaisi) : 250;
  if (!Number.isInteger(price) || price < 0 || price > 100_000) {
    console.log(
      ` ${c.red}✖️  Le prix doit être un entier entre 0 et 100 000 BW.${c.reset}`
    );
    return;
  }

  const targetSaisi = (
    await rl.question(
      " 🎯 Cible technique (ex. brushed_steel, touring_v6 — vide = dérivé du nom) : "
    )
  ).trim();
  if (isBackOrCancel(targetSaisi)) {
    console.log(`\n${c.dim}↩️  Ajout annulé.${c.reset}`);
    return;
  }

  const colorSaisie = (
    await rl.question(" 🎨 Couleur hex (défaut: #52e6c8) : ")
  ).trim();
  if (isBackOrCancel(colorSaisie)) {
    console.log(`\n${c.dim}↩️  Ajout annulé.${c.reset}`);
    return;
  }
  const color = /^#[0-9a-f]{6}$/i.test(colorSaisie) ? colorSaisie : "#52e6c8";

  const id = slugBlackworld(`${kindDef.value}-${name}`);
  const target = (targetSaisi || slugBlackworld(name)).replace(/-/g, "_");
  if (!/^[a-z0-9][a-z0-9-]{1,63}$/.test(id)) {
    console.log(` ${c.red}✖️  Identifiant généré invalide (${id}).${c.reset}`);
    return;
  }

  await sql`
    INSERT INTO "BlackworldShopItem"
      ("id", "kind", "target", "name", "subtitle", "description", "price", "rarity", "color", "source", "isActive")
    VALUES
      (${id}, ${kindDef.value}, ${target}, ${name}, ${subtitle || kindDef.label}, ${description}, ${price}, ${kindDef.rarity}, ${color}, 'admin', true)
    ON CONFLICT ("id") DO UPDATE SET
      "name" = EXCLUDED."name",
      "subtitle" = EXCLUDED."subtitle",
      "description" = EXCLUDED."description",
      "price" = EXCLUDED."price",
      "color" = EXCLUDED."color",
      "isActive" = true
  `;

  console.log(
    `\n ${c.brightGreen}✅ Objet « ${name} » enregistré dans la boutique BlackWorld (${price} BW, id: ${id}) !${c.reset}\n`
  );
}

async function ajouterRecompensePassBlackworld(rl: readline.Interface) {
  const defaultMonth = currentPassMonthKey();
  console.log(
    `\n${c.bold}🎟️  AJOUTER / PERSONNALISER UNE RÉCOMPENSE DU BLACKWORLD PASS${c.reset}`
  );
  console.log(
    `${c.dim}(50 paliers/mois · ${PASS_TIER_COST_BW} BW/palier · Mois courant : ${formatPassMonthLabel(defaultMonth)} [${defaultMonth}])${c.reset}\n`
  );

  const monthInput = (
    await rl.question(` 📅 Mois YYYY-MM (défaut: ${defaultMonth}) : `)
  ).trim();
  if (isBackOrCancel(monthInput)) {
    console.log(`\n${c.dim}↩️  Action annulée.${c.reset}`);
    return;
  }
  const monthKey = monthInput || defaultMonth;
  if (!isValidPassMonthKey(monthKey)) {
    console.log(
      ` ${c.red}✖️  Format invalide. Utilisez YYYY-MM (ex. ${defaultMonth}).${c.reset}`
    );
    return;
  }

  const tierInput = (
    await rl.question(` 🪜 Numéro d'étape [1-${PASS_TOTAL_TIERS}] : `)
  ).trim();
  if (isBackOrCancel(tierInput)) {
    console.log(`\n${c.dim}↩️  Action annulée.${c.reset}`);
    return;
  }
  const tier = Number(tierInput);
  if (!Number.isInteger(tier) || tier < 1 || tier > PASS_TOTAL_TIERS) {
    console.log(
      ` ${c.red}✖️  L'étape doit être un entier entre 1 et ${PASS_TOTAL_TIERS}.${c.reset}`
    );
    return;
  }

  const rewardName = (await rl.question(" 🎁 Nom de la récompense : ")).trim();
  if (isBackOrCancel(rewardName) || rewardName.length < 2) {
    console.log(`\n${c.dim}↩️  Action annulée.${c.reset}`);
    return;
  }

  const rewardDescription = (
    await rl.question(" 📝 Description de la récompense : ")
  ).trim();
  if (isBackOrCancel(rewardDescription) || rewardDescription.length < 3) {
    console.log(`\n${c.dim}↩️  Action annulée.${c.reset}`);
    return;
  }

  console.log(`\n ${c.bold}🏆 Type de récompense :${c.reset}`);
  PASS_REWARD_KINDS.forEach((k, i) => {
    console.log(`   ${c.brightCyan}[${i + 1}]${c.reset} ${k.label}`);
  });
  const rKindInput = (
    await rl.question(" 👉 Type [1-7] (défaut: 1 - BW) : ")
  ).trim();
  if (isBackOrCancel(rKindInput)) return;
  const rKindDef = PASS_REWARD_KINDS[rKindInput ? Number(rKindInput) - 1 : 0];
  if (!rKindDef) {
    console.log(` ${c.red}✖️  Type invalide.${c.reset}`);
    return;
  }

  const rewardTarget = (
    await rl.question(
      " 🎯 Valeur ou identifiant cible (ex. 250 pour BW, ou slug d'objet) : "
    )
  ).trim();
  if (isBackOrCancel(rewardTarget) || !rewardTarget) return;

  console.log(`\n ${c.bold}⚡ Boost associé à cette étape :${c.reset}`);
  PASS_BOOST_KINDS.forEach((k, i) => {
    console.log(`   ${c.brightCyan}[${i + 1}]${c.reset} ${k.label}`);
  });
  const bKindInput = (
    await rl.question(" 👉 Boost [1-5] (défaut: 1 - BW) : ")
  ).trim();
  if (isBackOrCancel(bKindInput)) return;
  const bKindDef = PASS_BOOST_KINDS[bKindInput ? Number(bKindInput) - 1 : 0];
  if (!bKindDef) {
    console.log(` ${c.red}✖️  Boost invalide.${c.reset}`);
    return;
  }

  const boostValInput = (
    await rl.question(` 📈 Valeur du boost (défaut: ${bKindDef.defaultVal}) : `)
  ).trim();
  const boostValue = boostValInput
    ? Number(boostValInput)
    : bKindDef.defaultVal;
  const boostDurationMin = 30;
  const boostLabel = `${bKindDef.label.replace("(+%)", `+${boostValue} %`).replace("(+pts)", `+${boostValue}`)} (${boostDurationMin} min)`;

  await sql`
    INSERT INTO "BlackworldPassTier"
      ("monthKey", "tier", "costBw", "rewardKind", "rewardTarget", "rewardName", "rewardDescription", "boostKind", "boostLabel", "boostValue", "boostDurationMin", "color")
    VALUES
      (${monthKey}, ${tier}, ${PASS_TIER_COST_BW}, ${rKindDef.value}, ${rewardTarget}, ${rewardName}, ${rewardDescription}, ${bKindDef.value}, ${boostLabel}, ${boostValue}, ${boostDurationMin}, '#52e6c8')
    ON CONFLICT ("monthKey", "tier") DO UPDATE SET
      "rewardKind" = EXCLUDED."rewardKind",
      "rewardTarget" = EXCLUDED."rewardTarget",
      "rewardName" = EXCLUDED."rewardName",
      "rewardDescription" = EXCLUDED."rewardDescription",
      "boostKind" = EXCLUDED."boostKind",
      "boostLabel" = EXCLUDED."boostLabel",
      "boostValue" = EXCLUDED."boostValue",
      "boostDurationMin" = EXCLUDED."boostDurationMin"
  `;

  console.log(
    `\n ${c.brightGreen}✅ Palier #${tier} (${formatPassMonthLabel(monthKey)}) mis à jour : « ${rewardName} » + ${boostLabel} (${PASS_TIER_COST_BW} BW) !${c.reset}\n`
  );
}

export async function runBlackworldShopManager(rl: readline.Interface) {
  console.log(`\n${c.brightCyan}🏙️  BOUTIQUE & PASS BLACKWORLD${c.reset}`);
  console.log(
    `  ${c.brightCyan}[1]${c.reset} ➕ Ajouter un objet à la boutique BlackWorld`
  );
  console.log(
    `  ${c.brightCyan}[2]${c.reset} 🎟️  Ajouter / modifier une récompense du BlackWorld Pass`
  );
  console.log(
    `  ${c.brightCyan}[3]${c.reset} 📋 Lister les objets de la boutique BlackWorld`
  );
  console.log(`  ${c.white}[0]${c.reset} ↩️  Retour`);

  const choix = (
    await rl.question(`\n ${c.brightYellow}👉 Votre choix [0-3] : ${c.reset}`)
  )
    .trim()
    .toLowerCase();

  if (choix === "1" || choix === "+") {
    await ajouterArticleBlackworld(rl);
  } else if (choix === "2" || choix === "p") {
    await ajouterRecompensePassBlackworld(rl);
  } else if (choix === "3" || choix === "l") {
    await listerArticlesBlackworld();
  } else if (choix === "0" || isBackOrCancel(choix)) {
    console.log(`\n${c.dim}↩️  Retour au menu.${c.reset}`);
  } else {
    console.log(` ${c.red}⚠️  Choix invalide.${c.reset}`);
  }
}

/**
 * Sélecteur unifié de boutiques : permet à l'administrateur d'ajouter des
 * objets et récompenses dans la boutique de son choix (Quizzly ou BlackWorld).
 */
export async function runShopHubManager(rl: readline.Interface) {
  console.log(
    `\n${c.bold}🛍️  GESTION DES BOUTIQUES & RÉCOMPENSES (QUIZZLY / BLACKWORLD)${c.reset}`
  );
  console.log(
    `  ${c.brightMagenta}[1]${c.reset} 🎓 Quizzly    — Articles, cadres, titres, badges & offres`
  );
  console.log(
    `  ${c.brightCyan}[2]${c.reset} 🏙️  BlackWorld — Objets boutique (BW) & BlackWorld Pass (50 paliers/mois)`
  );
  console.log(`  ${c.white}[0]${c.reset} ↩️  Retour`);

  const choix = (
    await rl.question(
      `\n ${c.brightYellow}👉 Boutique cible [0-2] : ${c.reset}`
    )
  )
    .trim()
    .toLowerCase();

  if (choix === "1" || choix === "quizzly" || choix === "q") {
    await runQuizzlyShopManager(rl);
  } else if (
    choix === "2" ||
    choix === "blackworld" ||
    choix === "bw" ||
    choix === "blackline"
  ) {
    await runBlackworldShopManager(rl);
  } else if (choix === "0" || isBackOrCancel(choix)) {
    console.log(`\n${c.dim}↩️  Retour au menu.${c.reset}`);
  } else {
    console.log(` ${c.red}⚠️  Choix invalide.${c.reset}`);
  }
}
