import { stdin as input, stdout as output } from "node:process";
import * as readline from "node:readline/promises";
import { c, isBackOrCancel, isYes, sql } from "./admin-shared.ts";

async function ensureNotificationTables() {
  try {
    await sql`
      CREATE TABLE IF NOT EXISTS "Notification" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "userId" text NOT NULL,
        "type" varchar NOT NULL,
        "title" text NOT NULL,
        "body" text,
        "link" text,
        "isRead" boolean DEFAULT false NOT NULL,
        "createdAt" timestamp DEFAULT now() NOT NULL
      )
    `;
    await sql`CREATE INDEX IF NOT EXISTS "Notification_userId_idx" ON "Notification" USING btree ("userId")`;
    await sql`CREATE INDEX IF NOT EXISTS "Notification_createdAt_idx" ON "Notification" USING btree ("createdAt" DESC)`;
    await sql`CREATE INDEX IF NOT EXISTS "Notification_userId_isRead_idx" ON "Notification" USING btree ("userId","isRead")`;
    await sql`
      CREATE TABLE IF NOT EXISTS "user_notification_prefs" (
        "userId" text PRIMARY KEY NOT NULL,
        "enabled" boolean DEFAULT false NOT NULL,
        "aiResponse" boolean DEFAULT true NOT NULL,
        "projectCreated" boolean DEFAULT true NOT NULL,
        "mcpCreated" boolean DEFAULT true NOT NULL,
        "mcpAccessRequest" boolean DEFAULT true NOT NULL,
        "news" boolean DEFAULT true NOT NULL,
        "regenerateMode" varchar DEFAULT 'truncate' NOT NULL,
        "createdAt" timestamp DEFAULT now() NOT NULL,
        "updatedAt" timestamp DEFAULT now() NOT NULL
      )
    `;
  } catch (e: any) {
    console.error("❌ Erreur création tables notifications :", e.message);
  }
}

export async function sendNewsNotificationToEligibleUsers(
  title: string,
  body: string | null,
  link: string | null
) {
  await ensureNotificationTables();
  const eligible = (await sql`
    SELECT "userId" FROM "user_notification_prefs"
    WHERE "enabled" = true AND "news" = true
  `) as unknown as { userId: string }[];

  if (eligible.length === 0) {
    console.log(
      ` ${c.yellow}⚠️  Aucun utilisateur éligible (enabled=true & news=true).${c.reset}`
    );
    return { eligible: 0, sent: 0 };
  }

  console.log(
    ` ${c.cyan}📢 Envoi à ${eligible.length} utilisateur(s) éligible(s)...${c.reset}`
  );
  let sent = 0;
  for (let i = 0; i < eligible.length; i += 500) {
    const chunk = eligible.slice(i, i + 500);
    for (const u of chunk) {
      try {
        await sql`
          INSERT INTO "Notification" ("userId", "type", "title", "body", "link")
          VALUES (${u.userId}, 'news', ${title}, ${body}, ${link})
        `;
        sent++;
      } catch (err: any) {
        console.error(
          ` ${c.red}✖️  Erreur pour ${u.userId}: ${err.message}${c.reset}`
        );
      }
    }
  }
  console.log(
    ` ${c.brightGreen}✅ ${sent} notification(s) "Actualités" créée(s) en BDD !${c.reset}`
  );
  return { eligible: eligible.length, sent };
}

async function handleSendNewsInteractive(rl: readline.Interface) {
  console.log(
    `\n${c.bold}📢 ENVOI D'UNE NOTIFICATION D'ACTUALITÉS mAI${c.reset}`
  );
  console.log(
    `${c.dim}Cette notification sera enregistrée en BDD pour chaque utilisateur ayant activé Notifications > Actualités.${c.reset}`
  );
  console.log(`${c.dim}(💡 Tapez 'r' pour annuler)${c.reset}\n`);

  const title = (
    await rl.question(
      " 🏷️  Titre de la notification (ex: Nouveautés mAI - Été 2026) : "
    )
  ).trim();

  if (!title || isBackOrCancel(title)) {
    console.log(`\n${c.dim}↩️  Envoi annulé.${c.reset}`);
    return;
  }

  const body = (
    await rl.question(" 📝 Message / Corps (facultatif, max 500c) : ")
  ).trim();
  if (isBackOrCancel(body)) {
    console.log(`\n${c.dim}↩️  Envoi annulé.${c.reset}`);
    return;
  }

  const link = (
    await rl.question(
      " 🔗 Lien de redirection (facultatif, ex: /settings ou https://mai-officiel.vercel.app) : "
    )
  ).trim();
  if (isBackOrCancel(link)) {
    console.log(`\n${c.dim}↩️  Envoi annulé.${c.reset}`);
    return;
  }

  console.log(`\n${c.bold}📢 APERÇU DE LA NOTIFICATION :${c.reset}`);
  console.log(`  • Titre   : ${title}`);
  console.log(`  • Corps   : ${body || "(vide)"}`);
  console.log(`  • Lien    : ${link || "(aucun)"}`);

  const confirm = (
    await rl.question(`\n❓ Confirmer l'envoi de cette notification ? (o/N) : `)
  ).trim();

  if (!isYes(confirm)) {
    console.log(`\n${c.dim}↩️  Envoi annulé.${c.reset}`);
    return;
  }

  await sendNewsNotificationToEligibleUsers(title, body || null, link || null);
}

async function handleListRecentNotifications(rl: readline.Interface) {
  console.log(`\n${c.bold}📋 NOTIFICATIONS RÉCENTES EN BDD${c.reset}`);
  const limitIn = (
    await rl.question(" 🔢 Nombre à afficher (défaut: 10) : ")
  ).trim();
  const limit = Math.min(Math.max(Number.parseInt(limitIn, 10) || 10, 1), 50);

  try {
    const rows =
      await sql`SELECT "id", "userId", "type", "title", "isRead", "createdAt" FROM "Notification" ORDER BY "createdAt" DESC LIMIT ${limit}`;
    if (rows.length === 0) {
      console.log(`\n${c.dim}ℹ️  Aucune notification en BDD.${c.reset}\n`);
      return;
    }
    console.log(`\n${"─".repeat(110)}`);
    console.log(
      `| ${"TYPE".padEnd(16)} | ${"TITRE".padEnd(30)} | ${"DESTINATAIRE".padEnd(20)} | ${"LU".padEnd(
        10
      )} | ${"DATE".padEnd(20)} |`
    );
    console.log("─".repeat(110));
    for (const r of rows as any[]) {
      const t = String(r.type).padEnd(16);
      const ttl = String(r.title).slice(0, 30).padEnd(30);
      const uid = String(r.userId).slice(0, 20).padEnd(20);
      const lu = (r.isRead ? "✅ Lu" : "📬 Non lu").padEnd(10);
      const d = new Date(r.createdAt).toLocaleString("fr-FR").padEnd(20);
      console.log(`| ${t} | ${ttl} | ${uid} | ${lu} | ${d} |`);
    }
    console.log(`${"─".repeat(110)}\n`);
  } catch (e: any) {
    console.error("❌ Erreur lors de la lecture :", e.message);
  }
}

export async function runNotificationManager(parentRl?: readline.Interface) {
  await ensureNotificationTables();
  const rl = parentRl ?? readline.createInterface({ input, output });

  console.log("\n=======================================================");
  console.log(" 🔔 GESTIONNAIRE NOTIFICATIONS & ACTUALITÉS mAI");
  console.log("=======================================================");

  let running = true;
  while (running) {
    console.log(`\n${c.bold}--- MENU NOTIFICATIONS ---${c.reset}`);
    console.log(
      "  [1] 📢 Envoyer une notification Actualités Broadcast (raccourci: 'e')"
    );
    console.log(
      "  [2] 📋 Lister les notifications récentes            (raccourci: 'l')"
    );
    console.log(
      "  [3] 🧹 Purger les notifications lues (>30j)          (raccourci: 'p')"
    );
    console.log(
      "  [0] ↩️  Retour au menu principal                     (raccourci: 'r', 'q', 'exit')"
    );

    const rawChoice = (
      await rl.question(`\n ${c.brightYellow}👉 Votre choix [0-3] : ${c.reset}`)
    ).trim();
    const choice = rawChoice.toLowerCase();

    if (choice === "1" || choice === "e") {
      await handleSendNewsInteractive(rl);
    } else if (choice === "2" || choice === "l") {
      await handleListRecentNotifications(rl);
    } else if (choice === "3" || choice === "p") {
      const confirm = (
        await rl.question(
          " ⚠️  Supprimer les notifications lues de plus de 30 jours ? (o/N) : "
        )
      ).trim();
      if (isYes(confirm)) {
        const res =
          await sql`DELETE FROM "Notification" WHERE "isRead" = true AND "createdAt" < NOW() - INTERVAL '30 days' RETURNING "id"`;
        console.log(
          `\n${c.brightGreen}✅ ${res.length} notifications purgées avec succès !${c.reset}\n`
        );
      } else {
        console.log(`\n${c.dim}↩️  Purge annulée.${c.reset}`);
      }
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
// 8. QUIZZLY : BOUTIQUE ET CRÉDIT (ADMINISTRATION)
// ─────────────────────────────────────────────
