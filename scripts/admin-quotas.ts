import type * as readline from "node:readline/promises";
import { sendEmail } from "./admin-email.ts";
import { buildQuotaEmailHtml, c, isYes, sql } from "./admin-shared.ts";

export async function resetApiUsage(notifyUsers = true) {
  console.log(
    `\n${c.cyan}🔑 Réinitialisation des usages des clés d'API (mprojects_api_keys)...${c.reset}`
  );
  await sql`UPDATE mprojects_api_keys SET request_count = 0`;
  console.log(
    `${c.brightGreen}✅ Succès : Tous les compteurs de requêtes d'API ont été remis à 0 !${c.reset}`
  );

  if (!notifyUsers) {
    return;
  }

  const users =
    (await sql`SELECT email, username FROM users WHERE notify_limits = TRUE`) as unknown as {
      email: string;
      username: string;
    }[];
  if (users.length === 0) {
    console.log(
      ` ${c.dim}ℹ️  Aucun utilisateur inscrit aux notifications de limites.${c.reset}`
    );
    return;
  }

  console.log(
    ` ${c.brightYellow}📧 Envoi des e-mails de notification à ${users.length} utilisateur(s)...${c.reset}`
  );
  let success = 0;
  for (const user of users) {
    const html = buildQuotaEmailHtml(
      "Réinitialisation de vos quotas d'API",
      user.username,
      "Vos quotas de requêtes d'API mAI ont été réinitialisés pour la nouvelle période.",
      "Quotas d'API réinitialisés à 100%"
    );

    try {
      const sent = await sendEmail({
        html,
        subject: "Vos quotas API mAI ont été réinitialisés",
        to: user.email,
      });
      if (sent) {
        success++;
      }
      await new Promise((r) => setTimeout(r, 100));
    } catch (err: any) {
      console.error(
        ` ${c.red}✖️  Erreur d'envoi pour ${user.email}: ${err?.message || err}${c.reset}`
      );
    }
  }

  console.log(
    ` ${c.brightGreen}✉️  ${success} notification(s) e-mail envoyée(s) avec succès !${c.reset}`
  );
}

// ─────────────────────────────────────────────
// 2. RÉINITIALISATION DES USAGES mAI (TOKENS HEBDOMADAIRES)
// ─────────────────────────────────────────────
export async function resetMaiUsage(notifyUsers = true) {
  console.log(
    `\n${c.cyan}🧠 Réinitialisation des tokens hebdomadaires mAI (weekly_usage)...${c.reset}`
  );
  await sql`UPDATE weekly_usage SET tokens_used = 0`;
  console.log(
    `${c.brightGreen}✅ Succès : Tous les compteurs de tokens mAI ont été remis à 0 !${c.reset}`
  );

  if (!notifyUsers) {
    return;
  }

  const users =
    (await sql`SELECT email, username FROM users WHERE notify_limits = TRUE`) as unknown as {
      email: string;
      username: string;
    }[];
  if (users.length === 0) {
    console.log(
      ` ${c.dim}ℹ️  Aucun utilisateur inscrit aux notifications de limites.${c.reset}`
    );
    return;
  }

  console.log(
    ` ${c.brightYellow}📧 Envoi des e-mails de notification à ${users.length} utilisateur(s)...${c.reset}`
  );
  let success = 0;
  for (const user of users) {
    const html = buildQuotaEmailHtml(
      "Réinitialisation de vos quotas mAI",
      user.username,
      "Vos quotas de tokens hebdomadaires pour les modèles mAI ont été réinitialisés.",
      "Quotas mAI réinitialisés à 100%"
    );

    try {
      const sent = await sendEmail({
        html,
        subject: "Vos quotas mAI ont été réinitialisés",
        to: user.email,
      });
      if (sent) {
        success++;
      }
      await new Promise((r) => setTimeout(r, 100));
    } catch (err: any) {
      console.error(
        ` ${c.red}✖️  Erreur d'envoi pour ${user.email}: ${err?.message || err}${c.reset}`
      );
    }
  }

  console.log(
    ` ${c.brightGreen}✉️  ${success} notification(s) e-mail envoyée(s) avec succès !${c.reset}`
  );
}

// ─────────────────────────────────────────────
// 3. RÉINITIALISATION DES USAGES IMAGES
// ─────────────────────────────────────────────
export async function resetImageUsage() {
  console.log(
    `\n${c.cyan}🖼️  Réinitialisation des quotas journaliers de génération d'images...${c.reset}`
  );
  await sql`UPDATE mprojects_daily_image_usage SET images_generated = 0, updated_at = NOW() WHERE usage_date = CURRENT_DATE`;
  console.log(
    `${c.brightGreen}✅ Succès : Les quotas journaliers d'images ont été réinitialisés pour aujourd'hui !${c.reset}`
  );
}

// ─────────────────────────────────────────────
// 3b. RÉINITIALISATION DES USAGES AUDIO
// ─────────────────────────────────────────────
export async function resetAudioUsage(notifyUsers = true) {
  console.log(
    `\n${c.cyan}🎙️  Réinitialisation des quotas audio (weekly_speech_usage)...${c.reset}`
  );
  await sql`UPDATE weekly_speech_usage SET tokens_used = 0, requests_count = 0`;
  console.log(
    `${c.brightGreen}✅ Succès : Tous les compteurs de quotas audio ont été remis à 0 !${c.reset}`
  );

  if (!notifyUsers) {
    return;
  }

  const users =
    (await sql`SELECT email, username FROM users WHERE notify_limits = TRUE`) as unknown as {
      email: string;
      username: string;
    }[];
  if (users.length === 0) {
    console.log(
      ` ${c.dim}ℹ️  Aucun utilisateur inscrit aux notifications de limites.${c.reset}`
    );
    return;
  }

  console.log(
    ` ${c.brightYellow}📧 Envoi des e-mails de notification à ${users.length} utilisateur(s)...${c.reset}`
  );
  let success = 0;
  for (const user of users) {
    const html = buildQuotaEmailHtml(
      "Réinitialisation de vos quotas Audio",
      user.username,
      "Vos quotas de synthèse vocale et d'audio mAI ont été réinitialisés pour la nouvelle période.",
      "Quotas Audio réinitialisés à 100%"
    );

    try {
      const sent = await sendEmail({
        html,
        subject: "Vos quotas Audio mAI ont été réinitialisés",
        to: user.email,
      });
      if (sent) {
        success++;
      }
      await new Promise((r) => setTimeout(r, 100));
    } catch (err: any) {
      console.error(
        ` ${c.red}✖️  Erreur d'envoi pour ${user.email}: ${err?.message || err}${c.reset}`
      );
    }
  }

  console.log(
    ` ${c.brightGreen}✉️  ${success} notification(s) e-mail envoyée(s) avec succès !${c.reset}`
  );
}

// ─────────────────────────────────────────────
// 4. RÉINITIALISATION GLOBALE (API + mAI + IMAGES + AUDIO)
// ─────────────────────────────────────────────
export async function resetAllUsage(
  notifyUsers = true,
  rl?: readline.Interface
) {
  if (rl) {
    console.log(
      `\n${c.brightYellow}⚠️  ATTENTION : RÉINITIALISATION GLOBALE DE TOUS LES QUOTAS ⚡${c.reset}`
    );
    console.log(
      `${c.dim}Cette action va remettre à 0 l'ensemble des compteurs (API, mAI, Images, Audio) pour tous les utilisateurs.${c.reset}`
    );
    const confirm = (
      await rl.question(
        ` ${c.bold}❓ Êtes-vous certain de vouloir exécuter cette réinitialisation ? (o/N) : ${c.reset}`
      )
    ).trim();

    if (!isYes(confirm)) {
      console.log(`\n${c.dim}↩️  Réinitialisation globale annulée.${c.reset}\n`);
      return;
    }
  }

  console.log(
    `\n${c.bgPurple}${c.bold}${c.brightWhite} ⚡ RÉINITIALISATION GLOBALE DE TOUS LES QUOTAS (API + mAI + IMAGES + AUDIO) ⚡ ${c.reset}`
  );
  await resetApiUsage(false);
  await resetMaiUsage(false);
  await resetImageUsage();
  await resetAudioUsage(false);

  if (notifyUsers) {
    const users =
      (await sql`SELECT email, username FROM users WHERE notify_limits = TRUE`) as unknown as {
        email: string;
        username: string;
      }[];
    if (users.length > 0) {
      console.log(
        `\n ${c.brightYellow}📧 Envoi d'une notification globale unifiée à ${users.length} utilisateur(s)...${c.reset}`
      );
      let success = 0;
      for (const user of users) {
        const html = buildQuotaEmailHtml(
          "Réinitialisation globale de vos quotas mAI",
          user.username,
          "L'ensemble de vos quotas de requêtes API, de tokens mAI, de génération d'images et de synthèse vocale/audio ont été réinitialisés à 100%.",
          "Tous les quotas réinitialisés à 100%"
        );

        try {
          const sent = await sendEmail({
            html,
            subject: "Tous vos quotas mAI ont été réinitialisés",
            to: user.email,
          });
          if (sent) {
            success++;
          }
          await new Promise((r) => setTimeout(r, 100));
        } catch (err: any) {
          console.error(
            ` ${c.red}✖️  Erreur pour ${user.email}: ${err?.message || err}${c.reset}`
          );
        }
      }
      console.log(
        ` ${c.brightGreen}✉️  ${success} e-mail(s) de réinitialisation globale envoyé(s) !${c.reset}`
      );
    }
  }

  console.log(
    `\n${c.brightGreen}${c.bold}✨ Tous les quotas ont été remis à zéro avec succès ! 🎉${c.reset}\n`
  );
}

// ─────────────────────────────────────────────
// 5. GESTIONNAIRE DE CODES D'ABONNEMENT
// ─────────────────────────────────────────────
