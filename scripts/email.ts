import nodemailer from "nodemailer";
import {
  renderSupportTicketCreatedEmailContent,
  renderSupportTicketUpdateEmailContent,
  renderVerificationEmailContent,
} from "../lib/email/templates.ts";

function maskEmail(email: string): string {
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
  console.log(
    `[EMAIL] action=${action} to=${maskedEmail} hasCode=${Boolean(code)}`
  );

  const { subject, html } = renderVerificationEmailContent({
    action,
    code,
    extraInfo,
  });

  await sendHtmlEmail(email, subject, html);
}

// ─────────────────────────────────────────────
// Envoi d'e-mail générique avec fallback
// ─────────────────────────────────────────────
export async function sendHtmlEmail(
  to: string,
  subject: string,
  html: string
): Promise<boolean> {
  // 1. Google Apps Script (Recommandé)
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

      // Google Apps Script renvoie un code 302 avec une URL de redirection temporaire vers script.googleusercontent.com/macros/echo.
      // Si le client HTTP suit la redirection en conservant la méthode POST, macros/echo rejette la requête avec un 405 Method Not Allowed.
      // Il faut obligatoirement suivre la redirection avec la méthode GET.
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
          console.log(`[EMAIL] Google Apps Script OK to=${maskedTo}`);
          return true;
        }
        console.error("Erreur de retour Google Apps Script :", data.error);
      } else {
        console.error(
          "Erreur HTTP Google Apps Script :",
          res.status,
          res.statusText
        );
      }
    } catch (err: any) {
      console.error(
        "Erreur envoi via Google Apps Script :",
        err?.message || err
      );
    }
  }

  // 2. Fallback Gmail SMTP via Nodemailer
  const gmailUser = getEnv("GMAIL_USER") || "tusseaumathias85@gmail.com";
  const gmailAppPass = getEnv("GMAIL_APP_PASSWORD");

  if (gmailUser && gmailAppPass) {
    try {
      const transporter = nodemailer.createTransport({
        auth: {
          pass: gmailAppPass,
          user: gmailUser,
        },
        service: "gmail",
      });

      await transporter.sendMail({
        from: `"mAI Support" <${gmailUser}>`,
        html,
        subject,
        to,
      });

      const maskedTo = maskEmail(to);
      console.log(`[EMAIL] Gmail SMTP OK to=${maskedTo}`);
      return true;
    } catch (err: any) {
      console.error("Erreur envoi Gmail SMTP :", err?.message || err);
    }
  } else {
    console.warn(
      "[EMAIL] Ni Google Apps Script ni Gmail SMTP configurés pour l'envoi."
    );
  }

  return false;
}

// ─────────────────────────────────────────────
// Notifications pour le Support & Signalement de bugs
// ─────────────────────────────────────────────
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
  // Fail-safe : sans boîte d'administration configurée, la copie est sautée.
  // Aucune adresse personnelle n'est devinée en dur.
  const adminEmail = getEnv("SUPPORT_ADMIN_EMAIL");
  if (!adminEmail) {
    console.warn(
      "[Support] SUPPORT_ADMIN_EMAIL absent : notification d'administration sautée."
    );
    return false;
  }

  const { subject, html } = renderSupportTicketCreatedEmailContent({
    appUrl,
    ticket,
  });

  return await sendHtmlEmail(adminEmail, subject, html);
}

/**
 * Envoie une notification par e-mail à l'utilisateur (ou à l'admin) lors d'une action ou d'une réponse.
 */
export async function sendSupportTicketUpdateEmail({
  ticket,
  recipientEmail,
  recipientName,
  message,
  newStatus,
  authorRole,
  appUrl = "https://m-ai.fr",
  isAiGenerated = false,
}: {
  ticket: SupportTicketEmailPayload;
  recipientEmail: string;
  recipientName: string;
  message: string;
  newStatus?: string;
  authorRole: "admin" | "user" | "system";
  appUrl?: string;
  isAiGenerated?: boolean;
}) {
  const { subject, html } = renderSupportTicketUpdateEmailContent({
    appUrl,
    isAiGenerated,
    isFromAdmin: authorRole === "admin",
    message,
    newStatus,
    recipientName,
    ticket,
  });

  return await sendHtmlEmail(recipientEmail, subject, html);
}
