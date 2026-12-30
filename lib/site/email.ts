import { logError, logInfo, logWarn } from "@/lib/api/error-response";
import { isLocalDevFallbackAllowed } from "@/lib/auth/jwt-secret";
import {
  renderSupportTicketCreatedEmailContent,
  renderSupportTicketUpdateEmailContent,
  renderVerificationEmailContent,
} from "@/lib/email/templates";
import { isCloudflareRuntime } from "@/lib/runtime/platform";

/**
 * Masque une adresse e-mail pour la journalisation.
 *
 * La regex historique `/(.{2}).*(@.*)/` laissait passer les parties locales
 * d'un seul caractère : l'adresse partait en clair dans les journaux. Une
 * partie locale d'un ou deux caractères n'est JAMAIS révélée ici (elle devient
 * `***`) ; au-delà, les deux premiers caractères sont conservés, comme avant.
 * Le domaine reste lisible : il n'identifie pas la personne.
 */
export function maskEmail(email: string): string {
  const value = String(email ?? "").trim();
  const at = value.lastIndexOf("@");
  if (at <= 0) return "***";
  const local = value.slice(0, at);
  const domain = value.slice(at);
  if (local.length <= 2) return `***${domain}`;
  return `${local.slice(0, 2)}***${domain}`;
}

function getEnv(key: string): string | undefined {
  if (typeof process !== "undefined" && process.env && process.env[key]) {
    return process.env[key];
  }
}

export async function sendVerificationEmail(
  email: string,
  code: string,
  action: string,
  extraInfo?: any
) {
  const maskedEmail = maskEmail(email);
  // Ne jamais journaliser le code : un OTP de réinitialisation de PIN doit
  // rester absent des logs, même en développement.
  logInfo(
    `Envoi e-mail action=${action} to=${maskedEmail} hasCode=${Boolean(code)}`
  );

  const { subject, html } = renderVerificationEmailContent({
    action,
    code,
    extraInfo,
  });

  const sent = await sendHtmlEmail(email, subject, html);
  // En développement local uniquement, lorsqu'aucun transport e-mail n'est
  // configuré, afficher l'OTP de connexion/inscription sur la console serveur
  // (jamais pour le PIN, jamais en production, jamais l'adresse complète).
  if (
    !sent &&
    code &&
    (action === "login" || action === "register") &&
    isLocalDevFallbackAllowed()
  ) {
    console.warn(
      `[dev-auth] Aucun transport e-mail configuré — code OTP (${action}) pour ${maskedEmail} : ${code}`
    );
  }
  return sent;
}

export async function sendHtmlEmail(
  to: string,
  subject: string,
  html: string
): Promise<boolean> {
  const googleScriptsUrl =
    getEnv("GOOGLE_SCRIPTS_URL") || getEnv("GOOGLE_SCRIPT_URL");
  const googleScriptSecret =
    getEnv("GOOGLE_SCRIPTS_SECRET") || getEnv("GOOGLE_SCRIPT_SECRET");

  if (googleScriptsUrl && googleScriptSecret) {
    try {
      let res = await fetch(googleScriptsUrl, {
        body: JSON.stringify({
          body: "Veuillez activer l'affichage HTML pour lire cet e-mail mAI.",
          htmlBody: html,
          secret: googleScriptSecret,
          subject,
          to,
        }),
        headers: {
          "Content-Type": "application/json",
        },
        method: "POST",
        redirect: "manual",
      });

      if (
        res.status === 301 ||
        res.status === 302 ||
        res.status === 303 ||
        res.status === 307 ||
        res.status === 308
      ) {
        const location =
          res.headers.get("Location") || res.headers.get("location");
        if (location) {
          res = await fetch(location, {
            method: "GET",
          });
        }
      }

      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.success) {
          const maskedTo = maskEmail(to);
          logInfo(`Envoi e-mail Google Apps Script OK to=${maskedTo}`);
          return true;
        }
        logError("Erreur de retour Google Apps Script", data.error);
      } else {
        logError(
          "Erreur HTTP Google Apps Script",
          `${res.status} ${res.statusText}`
        );
      }
    } catch (err: any) {
      logError("Erreur envoi via Google Apps Script", err?.message || err);
    }
  }

  const gmailUser = getEnv("GMAIL_USER");
  const gmailAppPass = getEnv("GMAIL_APP_PASSWORD");

  if (gmailUser && gmailAppPass) {
    if (isCloudflareRuntime()) {
      logWarn(
        "Transport SMTP nodemailer indisponible sur Cloudflare Workers : configurez GOOGLE_SCRIPTS_URL / GOOGLE_SCRIPTS_SECRET."
      );
      return false;
    }
    try {
      const { default: nodemailer } = await import("nodemailer");
      const transporter = nodemailer.createTransport({
        auth: {
          pass: gmailAppPass,
          user: gmailUser,
        },
        service: "gmail",
      });

      await transporter.sendMail({
        from: `"mAI Assistance" <${gmailUser}>`,
        html,
        subject,
        to,
      });

      const maskedTo = maskEmail(to);
      logInfo(`Envoi e-mail Gmail SMTP OK to=${maskedTo}`);
      return true;
    } catch (err: any) {
      logError("Erreur envoi Gmail SMTP", err?.message || err);
    }
  } else {
    logWarn("Ni Google Apps Script ni Gmail SMTP configurés pour l'envoi.");
  }

  return false;
}

export interface SupportTicketEmailPayload {
  category: string;
  created_at?: string;
  description: string;
  id: string;
  isAiGenerated?: boolean;
  priority: string;
  project: string;
  status?: string;
  ticket_number?: number | string;
  title: string;
  user_email: string;
  user_id: string;
  user_name: string;
  user_tier?: string;
}

export async function sendSupportTicketCreatedEmail({
  ticket,
  appUrl = "https://m-ai.fr",
}: {
  ticket: SupportTicketEmailPayload;
  appUrl?: string;
}) {
  const adminEmail = getEnv("SUPPORT_ADMIN_EMAIL");
  if (!adminEmail) {
    // Fail-safe : sans adresse d'administration configurée, la copie est
    // sautée. Aucune adresse personnelle n'est jamais devinée en dur.
    logWarn(
      "Notification de ticket sans adresse d'administration configurée : copie sautée."
    );
    return false;
  }

  const { subject, html } = renderSupportTicketCreatedEmailContent({
    appUrl,
    ticket,
  });

  return await sendHtmlEmail(adminEmail, subject, html);
}

export async function sendSupportTicketUpdateEmail({
  ticket,
  recipientEmail,
  recipientName,
  message,
  isFromAdmin: isFromAdminParam,
  newStatus,
  appUrl = "https://m-ai.fr",
  isAiGenerated = false,
  authorRole,
}: {
  ticket: SupportTicketEmailPayload;
  recipientEmail: string;
  recipientName: string;
  message: string;
  isFromAdmin?: boolean;
  newStatus?: string;
  appUrl?: string;
  isAiGenerated?: boolean;
  authorRole?: string;
}) {
  const isFromAdmin = isFromAdminParam ?? authorRole === "admin";
  const { subject, html } = renderSupportTicketUpdateEmailContent({
    appUrl,
    isAiGenerated,
    isFromAdmin,
    message,
    newStatus,
    recipientName,
    ticket,
  });

  return await sendHtmlEmail(recipientEmail, subject, html);
}
