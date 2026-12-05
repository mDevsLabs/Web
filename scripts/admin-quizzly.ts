import type * as readline from "node:readline/promises";
import { articleBoutique, type ShopKind } from "../lib/quizzly/shop.ts";
import { c, isBackOrCancel, isYes, sql } from "./admin-shared.ts";

const QUIZZLY_KINDS: readonly { label: string; value: ShopKind }[] = [
  { label: "Cadre cosmétique (avatar)", value: "frame" },
  { label: "Titre de profil", value: "title" },
  { label: "Insigne de profil", value: "badge" },
  { label: "Booster d'XP", value: "boost" },
  { label: "Recharge de cœurs", value: "hearts" },
  { label: "Gel de série", value: "freeze" },
  { label: "Bouclier de ligue", value: "shield" },
  { label: "Offre du jour", value: "daily" },
];

function slugQuizzly(valeur: string): string {
  return valeur
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

async function listerArticlesQuizzly() {
  const articles = (await sql`
    SELECT "id", "label", "description", "kind", "price"
    FROM "QuizzlyShopItem"
    ORDER BY "createdAt" DESC
  `) as unknown as {
    description: string;
    id: string;
    kind: string;
    label: string;
    price: number;
  }[];

  if (articles.length === 0) {
    console.log(
      `\n ${c.dim}ℹ️  Aucun article personnalisé dans "QuizzlyShopItem".${c.reset}`
    );
    return;
  }

  console.log(
    `\n${c.bold}📋 ${articles.length} article(s) personnalisé(s)${c.reset}`
  );
  for (const article of articles) {
    console.log(
      ` ${c.brightCyan}•${c.reset} ${article.label} (${article.id}) — ${article.kind}, 💎 ${article.price} gemmes`
    );
    console.log(`   ${c.dim}${article.description}${c.reset}`);
  }
}

async function ajouterArticleQuizzly(rl: readline.Interface) {
  console.log(`\n${c.bold}🎁 NOUVEL ARTICLE OU OFFRE QUIZZLY${c.reset}`);
  console.log(`${c.dim}(💡 Tapez 'r' pour annuler)${c.reset}\n`);

  const label = (await rl.question(" 🏷️  Nom : ")).trim();
  if (isBackOrCancel(label)) {
    console.log(`\n${c.dim}↩️  Ajout annulé.${c.reset}`);
    return;
  }
  if (label.length < 2 || label.length > 60) {
    console.log(
      ` ${c.red}✖️  Le nom doit contenir entre 2 et 60 caractères.${c.reset}`
    );
    return;
  }

  const description = (await rl.question(" 📝 Description : ")).trim();
  if (isBackOrCancel(description)) {
    console.log(`\n${c.dim}↩️  Ajout annulé.${c.reset}`);
    return;
  }
  if (description.length < 3 || description.length > 300) {
    console.log(
      ` ${c.red}✖️  La description doit contenir entre 3 et 300 caractères.${c.reset}`
    );
    return;
  }

  console.log(`\n ${c.bold}📦 Catégorie :${c.reset}`);
  QUIZZLY_KINDS.forEach((kind, index) => {
    console.log(`   ${c.brightCyan}[${index + 1}]${c.reset} ${kind.label}`);
  });
  const choixKind = (
    await rl.question(" 👉 Catégorie [1-8] (défaut: 1 - cadre) : ")
  ).trim();

  if (isBackOrCancel(choixKind)) {
    console.log(`\n${c.dim}↩️  Ajout annulé.${c.reset}`);
    return;
  }

  const indexKind = choixKind ? Number(choixKind) - 1 : 0;
  const kind = QUIZZLY_KINDS[indexKind]?.value;
  if (!kind) {
    console.log(` ${c.red}✖️  Catégorie invalide.${c.reset}`);
    return;
  }

  const prixSaisi = (
    await rl.question(" 💎 Prix en gemmes (défaut: 100) : ")
  ).trim();

  if (prixSaisi !== "0" && isBackOrCancel(prixSaisi)) {
    console.log(`\n${c.dim}↩️  Ajout annulé.${c.reset}`);
    return;
  }

  const price = prixSaisi ? Number(prixSaisi) : 100;
  if (!Number.isInteger(price) || price < 0 || price > 50_000) {
    console.log(
      ` ${c.red}✖️  Le prix doit être un entier entre 0 et 50 000 gemmes.${c.reset}`
    );
    return;
  }

  const idSaisi = (
    await rl.question(" 🆔 Identifiant (laisser vide pour dériver du nom) : ")
  ).trim();

  if (isBackOrCancel(idSaisi)) {
    console.log(`\n${c.dim}↩️  Ajout annulé.${c.reset}`);
    return;
  }

  const id = slugQuizzly(idSaisi || label);
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(id)) {
    console.log(
      ` ${c.red}✖️  Identifiant invalide : 2 à 40 caractères, minuscules, chiffres et tirets.${c.reset}`
    );
    return;
  }
  if (articleBoutique(id)) {
    console.log(
      ` ${c.red}✖️  L'identifiant « ${id} » appartient déjà au catalogue de base.${c.reset}`
    );
    return;
  }

  const existant = (await sql`
    SELECT 1 FROM "QuizzlyShopItem" WHERE "id" = ${id} LIMIT 1
  `) as unknown as unknown[];
  if (existant.length > 0) {
    console.log(
      ` ${c.red}✖️  L'article « ${id} » existe déjà ; choisissez un autre identifiant.${c.reset}`
    );
    return;
  }

  await sql`
    INSERT INTO "QuizzlyShopItem" ("id", "label", "description", "kind", "price")
    VALUES (${id}, ${label}, ${description}, ${kind}, ${price})
  `;
  console.log(
    `\n ${c.brightGreen}✅ Article « ${label} » ajouté à la boutique avec succès (${price} gemmes) ! 🎉${c.reset}\n`
  );
}

export async function runQuizzlyShopManager(rl: readline.Interface) {
  console.log(`\n${c.brightMagenta}🛍️  BOUTIQUE QUIZZLY${c.reset}`);
  console.log(
    `  ${c.brightCyan}[1]${c.reset} ➕ Ajouter un article ou une offre (raccourci: 'c' ou '+')`
  );
  console.log(
    `  ${c.brightCyan}[2]${c.reset} 📋 Lister les articles            (raccourci: 'l')`
  );
  console.log(
    `  ${c.white}[0]${c.reset} ↩️  Retour                         (raccourci: 'r', 'q')`
  );

  const choix = (
    await rl.question(`\n ${c.brightYellow}👉 Votre choix [0-2] : ${c.reset}`)
  )
    .trim()
    .toLowerCase();

  if (choix === "1" || choix === "c" || choix === "+") {
    await ajouterArticleQuizzly(rl);
  } else if (choix === "2" || choix === "l") {
    await listerArticlesQuizzly();
  } else if (choix === "0" || isBackOrCancel(choix)) {
    console.log(`\n${c.dim}↩️  Retour au menu.${c.reset}`);
  } else {
    console.log(` ${c.red}⚠️  Choix invalide.${c.reset}`);
  }
}

export async function crediterQuizzly(
  cible: string,
  gems: number,
  xp: number
): Promise<boolean> {
  const lignes = (await sql`
    SELECT id, username, email
    FROM users
    WHERE id::text = ${cible} OR username = ${cible} OR email = ${cible}
    LIMIT 1
  `) as unknown as { email: string; id: string; username: string }[];

  if (lignes.length === 0) {
    console.log(` ${c.red}✖️  Utilisateur « ${cible} » introuvable.${c.reset}`);
    return false;
  }

  const compte = lignes[0];
  await sql`
    INSERT INTO "QuizzlyProfile" ("userId")
    VALUES (${compte.id})
    ON CONFLICT ("userId") DO NOTHING
  `;

  const [maj] = (await sql`
    UPDATE "QuizzlyProfile"
    SET "gems" = GREATEST(0, "gems" + ${gems}),
        "xp" = GREATEST(0, "xp" + ${xp}),
        "updatedAt" = NOW()
    WHERE "userId" = ${compte.id}
    RETURNING "gems", "xp"
  `) as unknown as { gems: number; xp: number }[];

  console.log(
    ` ${c.brightGreen}✅ ${gems} gemme(s) 💎 et ${xp} XP ⚡ crédités à ${compte.username || compte.email} !${c.reset}`
  );
  console.log(
    ` ${c.dim}Nouveau solde : ${maj?.gems ?? 0} gemmes, ${maj?.xp ?? 0} XP.${c.reset}`
  );
  return true;
}

export async function runQuizzlyCreditManager(rl: readline.Interface) {
  console.log(
    `\n${c.brightMagenta}⚡ CRÉDITER DES GEMMES ET DE L'XP (QUIZZLY)${c.reset}`
  );
  console.log(`${c.dim}(💡 Tapez 'r' pour annuler)${c.reset}\n`);

  const cible = (await rl.question(" 👤 Pseudo, e-mail ou UUID : ")).trim();
  if (!cible || isBackOrCancel(cible)) {
    console.log(`\n${c.dim}↩️  Action annulée.${c.reset}`);
    return;
  }

  const gemsSaisi = (
    await rl.question(" 💎 Gemmes à créditer (défaut: 0) : ")
  ).trim();
  if (isBackOrCancel(gemsSaisi)) {
    console.log(`\n${c.dim}↩️  Action annulée.${c.reset}`);
    return;
  }

  const xpSaisi = (
    await rl.question(" ⚡ XP à créditer (défaut: 0) : ")
  ).trim();
  if (isBackOrCancel(xpSaisi)) {
    console.log(`\n${c.dim}↩️  Action annulée.${c.reset}`);
    return;
  }

  const gems = gemsSaisi ? Number(gemsSaisi) : 0;
  const xp = xpSaisi ? Number(xpSaisi) : 0;

  if (
    !Number.isInteger(gems) ||
    !Number.isInteger(xp) ||
    gems < 0 ||
    xp < 0 ||
    (gems === 0 && xp === 0)
  ) {
    console.log(
      ` ${c.red}✖️  Indiquez un montant entier positif de gemmes ou d'XP.${c.reset}`
    );
    return;
  }

  const confirm = (
    await rl.question(
      ` ❓ Confirmer le crédit de ${gems} gemmes et ${xp} XP à "${cible}" ? (o/N) : `
    )
  ).trim();

  if (!isYes(confirm)) {
    console.log(`\n${c.dim}↩️  Crédit annulé.${c.reset}`);
    return;
  }

  await crediterQuizzly(cible, gems, xp);
}

// ─────────────────────────────────────────────
// 9. SYNCHRONISATION DU CATALOGUE DES MODÈLES
// ─────────────────────────────────────────────
