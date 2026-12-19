/**
 * Gabarits e-mail HTML unifiés — thème clair minimaliste Noir & Blanc (avec
 * adaptation automatique au mode sombre des clients compatibles) et accents
 * sémantiques réservés aux alertes/statuts critiques.
 *
 * Aucun littéral d'adresse e-mail ni lecture d'horloge au niveau module
 * (`cacheComponents`-safe, année de copyright figée à 2027).
 */

export const EMAIL_COPYRIGHT_YEAR = "2027";
export const EMAIL_LOGO_URL = "https://upload.fs.fr/azq3C6GLea.png";

export type EmailTone = "neutral" | "info" | "success" | "warning" | "danger";

export function escapeEmailHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getToneAccent(tone: EmailTone): {
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
  border: string;
  tintBg: string;
} {
  switch (tone) {
    case "success":
      return {
        badgeBg: "#f0fdf4",
        badgeBorder: "#bbf7d0",
        badgeText: "#15803d",
        border: "#15803d",
        tintBg: "#fafafa",
      };
    case "warning":
      return {
        badgeBg: "#fffbeb",
        badgeBorder: "#fde68a",
        badgeText: "#b45309",
        border: "#b45309",
        tintBg: "#fafafa",
      };
    case "danger":
      return {
        badgeBg: "#fef2f2",
        badgeBorder: "#fecaca",
        badgeText: "#dc2626",
        border: "#dc2626",
        tintBg: "#fafafa",
      };
    case "info":
      return {
        badgeBg: "#eff6ff",
        badgeBorder: "#bfdbfe",
        badgeText: "#1d4ed8",
        border: "#1d4ed8",
        tintBg: "#fafafa",
      };
    default:
      return {
        badgeBg: "#f4f4f5",
        badgeBorder: "#e4e4e7",
        badgeText: "#18181b",
        border: "#09090b",
        tintBg: "#fafafa",
      };
  }
}

export function renderEmailButton({
  href,
  label,
}: {
  href: string;
  label: string;
}): string {
  return `
    <div style="text-align:center;margin:28px 0 12px 0;">
      <a class="mai-btn" href="${escapeEmailHtml(href)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background-color:#09090b;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;line-height:1.2;padding:13px 26px;border-radius:10px;border:1px solid #09090b;letter-spacing:-0.01em;">
        ${escapeEmailHtml(label)}
      </a>
    </div>
  `;
}

export function renderEmailCallout({
  html,
  tone = "neutral",
}: {
  html: string;
  tone?: EmailTone;
}): string {
  const accent = getToneAccent(tone);
  return `
    <div class="mai-callout" style="background-color:${accent.tintBg};border:1px solid #e4e4e7;border-left:3px solid ${accent.border};border-radius:10px;padding:14px 16px;margin:18px 0;font-size:13.5px;line-height:1.65;color:#27272a;">
      ${html}
    </div>
  `;
}

export function renderEmailBadge(
  label: string,
  tone: EmailTone = "neutral"
): string {
  const accent = getToneAccent(tone);
  return `<span style="display:inline-block;background-color:${accent.badgeBg};color:${accent.badgeText};border:1px solid ${accent.badgeBorder};font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;padding:4px 11px;border-radius:999px;">${escapeEmailHtml(label)}</span>`;
}

export function renderMinimalistEmailLayout({
  badge,
  badgeTone = "neutral",
  bodyHtml,
  footerSubtitle = "Plateforme d'Intelligence Artificielle Souveraine",
  subtitle,
  title,
}: {
  badge?: string;
  badgeTone?: EmailTone;
  bodyHtml: string;
  footerSubtitle?: string;
  subtitle?: string;
  title: string;
}): string {
  const badgeBlock = badge
    ? `<div style="margin-bottom:14px;">${renderEmailBadge(badge, badgeTone)}</div>`
    : "";
  const subtitleBlock = subtitle
    ? `<p class="mai-muted" style="margin:6px 0 0 0;font-size:13px;color:#52525b;font-weight:500;">${escapeEmailHtml(subtitle)}</p>`
    : "";

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>${escapeEmailHtml(title)}</title>
  <style>
    @media (prefers-color-scheme: dark) {
      body, .mai-outer { background-color: #09090b !important; color: #f4f4f5 !important; }
      .mai-card { background-color: #111113 !important; border-color: #27272a !important; }
      .mai-header, .mai-footer { background-color: #111113 !important; border-color: #27272a !important; }
      .mai-title, .mai-strong { color: #fafafa !important; }
      .mai-body { color: #d4d4d8 !important; }
      .mai-muted { color: #a1a1aa !important; }
      .mai-box, .mai-callout { background-color: #18181b !important; border-color: #27272a !important; color: #e4e4e7 !important; }
      .mai-btn { background-color: #fafafa !important; color: #09090b !important; border-color: #fafafa !important; }
      .mai-code { color: #ffffff !important; }
    }
  </style>
</head>
<body class="mai-outer" style="margin:0;padding:24px 12px;background-color:#f4f4f5;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b;-webkit-font-smoothing:antialiased;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:580px;margin:0 auto;">
    <tr>
      <td>
        <div class="mai-card" style="background-color:#ffffff;border:1px solid #e4e4e7;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(9,9,11,0.06);">
          <div class="mai-header" style="background-color:#ffffff;padding:28px 28px 22px 28px;border-bottom:1px solid #e4e4e7;text-align:left;">
            <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
              <tr>
                <td style="vertical-align:middle;">
                  <span style="display:inline-block;background-color:#09090b;border-radius:10px;padding:7px 13px;line-height:1;">
                    <img src="${EMAIL_LOGO_URL}" alt="mAI" style="height:24px;width:auto;max-width:120px;object-fit:contain;display:block;" />
                  </span>
                </td>
                <td style="text-align:right;vertical-align:middle;">
                  <span class="mai-muted" style="font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#71717a;">mDevsLabs</span>
                </td>
              </tr>
            </table>
            <div style="margin-top:20px;">
              ${badgeBlock}
              <h1 class="mai-title" style="margin:0;font-size:21px;font-weight:700;line-height:1.3;letter-spacing:-0.02em;color:#09090b;">
                ${escapeEmailHtml(title)}
              </h1>
              ${subtitleBlock}
            </div>
          </div>

          <div class="mai-body" style="padding:28px;font-size:14.5px;line-height:1.65;color:#27272a;">
            ${bodyHtml}
          </div>

          <div class="mai-footer" style="background-color:#fafafa;padding:18px 28px;border-top:1px solid #e4e4e7;text-align:left;font-size:12px;line-height:1.6;color:#71717a;">
            <p style="margin:0 0 2px 0;font-weight:600;color:#3f3f46;">© ${EMAIL_COPYRIGHT_YEAR} mAI — ${escapeEmailHtml(footerSubtitle)}</p>
            <p style="margin:0;color:#71717a;">Cet e-mail automatique a été envoyé de manière sécurisée.</p>
          </div>
        </div>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export interface VerificationBillingSummary {
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  company?: string;
  country?: string;
  currency?: string;
  fullName?: string;
  paymentMethod?: string;
  phone?: string;
  postalCode?: string;
  priceLabel?: string;
  taxId?: string;
}

export function renderVerificationEmailContent({
  action,
  code,
  extraInfo,
}: {
  action: string;
  code: string;
  extraInfo?: {
    billing?: VerificationBillingSummary;
    device?: string;
    location?: string;
    tier?: string;
  };
}): { html: string; subject: string } {
  let badge = "Sécurité";
  let badgeTone: EmailTone = "neutral";
  let subject = "Notification - mAI";
  let title = "Notification";
  let leadHtml = "";
  let showCode = Boolean(code);
  let extraBlock = "";

  switch (action) {
    case "register":
      badge = "Inscription";
      subject = "Vérifiez votre adresse e-mail - mAI";
      title = "Vérification d'inscription";
      leadHtml =
        'Voici votre code de vérification à 6 chiffres pour activer votre compte <strong class="mai-strong">mAI</strong> :';
      break;
    case "login":
      badge = "Connexion";
      subject = "Code de vérification de connexion - mAI";
      title = "Vérification de connexion";
      leadHtml =
        'Voici votre code de vérification à 6 chiffres pour sécuriser votre connexion à <strong class="mai-strong">mAI</strong> :';
      break;
    case "verify_new_email":
      badge = "Compte";
      subject = "Vérification de votre nouvelle adresse e-mail - mAI";
      title = "Changement d'adresse e-mail";
      leadHtml =
        "Saisissez ce code de vérification pour confirmer votre nouvelle adresse e-mail :";
      break;
    case "delete_account":
      badge = "Action sensible";
      badgeTone = "danger";
      subject = "Code de suppression de compte - mAI";
      title = "Suppression du compte";
      leadHtml =
        "Vous avez demandé la suppression définitive de votre compte. Voici votre code de confirmation à 8 chiffres :";
      break;
    case "secure_chat_reset":
      badge = "Sécurité";
      badgeTone = "warning";
      subject = "Réinitialisation du code PIN - mAI";
      title = "Réinitialisation du code PIN";
      leadHtml =
        'Voici votre code de vérification à 6 chiffres pour réinitialiser le code PIN de votre conversation sécurisée <strong class="mai-strong">mAI</strong> :';
      break;
    case "subscription_unlocked": {
      const tierUnlocked = escapeEmailHtml(extraInfo?.tier || "Pro");
      badge = "Abonnement activé";
      badgeTone = "success";
      subject = `Confirmation d'activation — Forfait ${tierUnlocked} - mAI`;
      title = `Forfait ${tierUnlocked} activé`;
      showCode = false;
      leadHtml = `Nous confirmons l'activation de votre abonnement <strong class="mai-strong">${tierUnlocked}</strong> sur <strong class="mai-strong">mAI</strong>. Vos nouveaux quotas (tokens hebdomadaires, images, audio et stockage) sont disponibles immédiatement.`;

      const billing = extraInfo?.billing;
      if (billing) {
        const addressParts = [
          billing.addressLine1,
          billing.addressLine2,
          [billing.postalCode, billing.city].filter(Boolean).join(" "),
          billing.country,
        ]
          .filter(Boolean)
          .map((part) => escapeEmailHtml(part))
          .join("<br>");

        extraBlock = `
          <div class="mai-box" style="background-color:#fafafa;border:1px solid #e4e4e7;border-radius:12px;padding:16px 18px;margin:20px 0;">
            <p style="margin:0 0 10px 0;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#71717a;">Récapitulatif de commande et facturation</p>
            <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="font-size:13px;line-height:1.55;">
              <tr>
                <td style="padding:4px 0;color:#71717a;width:42%;">Forfait activé</td>
                <td class="mai-strong" style="padding:4px 0;color:#09090b;font-weight:600;">mAI ${tierUnlocked}</td>
              </tr>
              ${
                billing.priceLabel
                  ? `<tr><td style="padding:4px 0;color:#71717a;">Tarif de référence</td><td class="mai-strong" style="padding:4px 0;color:#09090b;font-weight:600;">${escapeEmailHtml(billing.priceLabel)}</td></tr>`
                  : ""
              }
              <tr>
                <td style="padding:4px 0;color:#71717a;">Moyen de paiement</td>
                <td class="mai-strong" style="padding:4px 0;color:#09090b;font-weight:600;">${escapeEmailHtml(billing.paymentMethod || "Code")}</td>
              </tr>
              ${
                billing.fullName
                  ? `<tr><td style="padding:4px 0;color:#71717a;">Titulaire</td><td style="padding:4px 0;">${escapeEmailHtml(billing.fullName)}</td></tr>`
                  : ""
              }
              ${
                billing.company
                  ? `<tr><td style="padding:4px 0;color:#71717a;">Entreprise / TVA</td><td style="padding:4px 0;">${escapeEmailHtml(billing.company)}${billing.taxId ? ` (${escapeEmailHtml(billing.taxId)})` : ""}</td></tr>`
                  : ""
              }
              ${
                billing.phone
                  ? `<tr><td style="padding:4px 0;color:#71717a;">Téléphone</td><td style="padding:4px 0;">${escapeEmailHtml(billing.phone)}</td></tr>`
                  : ""
              }
              ${
                addressParts
                  ? `<tr><td style="padding:4px 0;vertical-align:top;color:#71717a;">Adresse de facturation</td><td style="padding:4px 0;">${addressParts}</td></tr>`
                  : ""
              }
            </table>
          </div>
        `;
      }
      break;
    }
    case "new_login": {
      badge = "Alerte de sécurité";
      badgeTone = "warning";
      subject = "Nouvelle connexion détectée - mAI";
      title = "Nouvelle connexion détectée";
      showCode = false;
      const device = escapeEmailHtml(extraInfo?.device || "Appareil inconnu");
      const location = escapeEmailHtml(extraInfo?.location || "Lieu inconnu");
      leadHtml =
        'Une nouvelle connexion à votre compte <strong class="mai-strong">mAI</strong> vient d\'être enregistrée :';
      extraBlock = `
        <div class="mai-box" style="background-color:#fafafa;border:1px solid #e4e4e7;border-radius:12px;padding:14px 16px;margin:18px 0;font-size:13.5px;line-height:1.6;">
          <div><span style="color:#71717a;">Appareil :</span> <strong class="mai-strong">${device}</strong></div>
          <div><span style="color:#71717a;">Localisation :</span> <strong class="mai-strong">${location}</strong></div>
        </div>
      `;
      break;
    }
    default:
      leadHtml =
        'Une opération vient d\'être enregistrée sur votre compte <strong class="mai-strong">mAI</strong>.';
      break;
  }

  const codeBlock = showCode
    ? `
      <div class="mai-box" style="background-color:#fafafa;border:1.5px solid #09090b;border-radius:12px;padding:22px 16px;text-align:center;margin:24px 0;">
        <div class="mai-code" style="font-size:32px;font-weight:800;letter-spacing:8px;color:#09090b;font-family:'JetBrains Mono',Consolas,Monaco,monospace;margin-bottom:8px;user-select:all;">
          ${escapeEmailHtml(code)}
        </div>
        <p class="mai-muted" style="font-size:12px;color:#71717a;margin:0;">Code à usage unique • Expire dans 10 minutes</p>
      </div>
    `
    : "";

  const bodyHtml = `
    <p style="margin-top:0;">Bonjour,</p>
    <p>${leadHtml}</p>
    ${codeBlock}
    ${extraBlock}
    <p class="mai-muted" style="font-size:12.5px;color:#71717a;margin-top:22px;margin-bottom:0;">
      Si vous n'êtes pas à l'origine de cette action, vous pouvez ignorer ce message ou vérifier vos paramètres de sécurité.
    </p>
  `;

  return {
    html: renderMinimalistEmailLayout({
      badge,
      badgeTone,
      bodyHtml,
      title,
    }),
    subject,
  };
}

export interface SupportEmailTicketInput {
  category: string;
  description: string;
  id: string;
  isAiGenerated?: boolean;
  priority: string;
  project: string;
  ticket_number?: number | string;
  title: string;
  user_email: string;
  user_name: string;
  user_tier?: string;
}

function getPriorityTone(priority: string): { label: string; tone: EmailTone } {
  const lower = priority.toLowerCase();
  if (lower === "urgent") return { label: "Critique / Urgent", tone: "danger" };
  if (lower === "high") return { label: "Haute", tone: "warning" };
  if (lower === "low") return { label: "Faible", tone: "info" };
  return { label: "Normale", tone: "success" };
}

export function renderSupportTicketCreatedEmailContent({
  appUrl = "https://m-ai.fr",
  ticket,
}: {
  appUrl?: string;
  ticket: SupportEmailTicketInput;
}): { html: string; subject: string } {
  const ticketRef = ticket.ticket_number
    ? `#TICK-${ticket.ticket_number}`
    : `#${ticket.id.slice(0, 8)}`;
  const subject = `[Assistance mAI] Nouveau ticket ${ticketRef} : ${ticket.title}`;
  const directLink = `${appUrl.replace(/\/$/, "")}/support/tickets/${ticket.id}`;
  const priorityInfo = getPriorityTone(ticket.priority || "medium");
  const safeDescription = escapeEmailHtml(ticket.description).replace(
    /\n/g,
    "<br>"
  );

  const bodyHtml = `
    <p style="margin-top:0;">Un utilisateur a ouvert une nouvelle demande d'assistance :</p>
    <div class="mai-box" style="background-color:#fafafa;border:1px solid #e4e4e7;border-radius:12px;padding:16px 18px;margin:18px 0;">
      <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="font-size:13px;line-height:1.55;">
        <tr>
          <td style="padding:4px 0;color:#71717a;width:110px;">Demandeur</td>
          <td class="mai-strong" style="padding:4px 0;color:#09090b;font-weight:600;">
            ${escapeEmailHtml(ticket.user_name)} (${escapeEmailHtml(ticket.user_email)})
            ${ticket.user_tier ? ` · ${renderEmailBadge(ticket.user_tier)}` : ""}
          </td>
        </tr>
        <tr>
          <td style="padding:4px 0;color:#71717a;">Projet</td>
          <td style="padding:4px 0;font-weight:600;">${escapeEmailHtml(ticket.project)}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;color:#71717a;">Catégorie</td>
          <td style="padding:4px 0;">${escapeEmailHtml(ticket.category)}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;color:#71717a;">Priorité</td>
          <td style="padding:4px 0;">${renderEmailBadge(priorityInfo.label, priorityInfo.tone)}</td>
        </tr>
      </table>
    </div>
    <p style="margin:18px 0 8px 0;font-size:13px;font-weight:700;color:#71717a;text-transform:uppercase;letter-spacing:0.06em;">
      ${escapeEmailHtml(ticket.title)}
    </p>
    ${renderEmailCallout({ html: safeDescription, tone: priorityInfo.tone })}
    ${renderEmailButton({ href: directLink, label: `Répondre au ticket ${ticketRef}` })}
  `;

  return {
    html: renderMinimalistEmailLayout({
      badge: `Ticket ${ticketRef}`,
      badgeTone: priorityInfo.tone,
      bodyHtml,
      footerSubtitle: "Centre d’assistance et de signalement technique",
      subtitle: `${ticket.project} · ${ticket.category}`,
      title: "Nouveau ticket de support",
    }),
    subject,
  };
}

export function renderSupportTicketUpdateEmailContent({
  appUrl = "https://m-ai.fr",
  isAiGenerated = false,
  isFromAdmin,
  message,
  newStatus,
  recipientName,
  ticket,
}: {
  appUrl?: string;
  isAiGenerated?: boolean;
  isFromAdmin: boolean;
  message: string;
  newStatus?: string;
  recipientName: string;
  ticket: SupportEmailTicketInput;
}): { html: string; subject: string } {
  const ticketRef = ticket.ticket_number
    ? `#TICK-${ticket.ticket_number}`
    : `#${ticket.id.slice(0, 8)}`;
  const subject = isFromAdmin
    ? `[Assistance mAI] Réponse à votre ticket ${ticketRef} : ${ticket.title}`
    : `[Assistance mAI] Nouveau message sur le ticket ${ticketRef}`;
  const directLink = `${appUrl.replace(/\/$/, "")}/support/tickets/${ticket.id}`;
  const safeMessage = escapeEmailHtml(message).replace(/\n/g, "<br>");

  const aiNotice =
    isAiGenerated || ticket.isAiGenerated
      ? renderEmailCallout({
          html: "<strong>Assistance IA :</strong> ce message a été rédigé avec l'aide de l'IA et validé pour votre ticket.",
          tone: "info",
        })
      : "";

  const statusNotice = newStatus
    ? renderEmailCallout({
        html: `<strong>Mise à jour de statut :</strong> le ticket est désormais marqué comme <em>${escapeEmailHtml(newStatus)}</em>.`,
        tone: "info",
      })
    : "";

  const bodyHtml = `
    <p style="margin-top:0;">Bonjour <strong class="mai-strong">${escapeEmailHtml(recipientName)}</strong>,</p>
    <p>${
      isFromAdmin
        ? "Un membre de l'équipe d'assistance <strong class=\"mai-strong\">mAI</strong> a répondu à votre demande :"
        : "Un nouveau message vient d'être ajouté au ticket :"
    }</p>
    ${renderEmailCallout({
      html: safeMessage,
      tone: isFromAdmin ? "success" : "neutral",
    })}
    ${aiNotice}
    ${statusNotice}
    ${renderEmailButton({ href: directLink, label: "Voir le fil de discussion" })}
  `;

  return {
    html: renderMinimalistEmailLayout({
      badge: `Ticket ${ticketRef}`,
      badgeTone: isFromAdmin ? "success" : "neutral",
      bodyHtml,
      footerSubtitle: "Centre d’assistance et de signalement technique",
      subtitle: ticket.title,
      title: isFromAdmin
        ? "Réponse de l'équipe d'assistance"
        : "Nouveau message sur votre ticket",
    }),
    subject,
  };
}

export function renderAccountUpdateEmailHtml({
  changes,
  newTier,
  supportUrl = "https://m-ai.fr/site/support",
  tempPassword,
  username,
}: {
  changes: Array<{
    icon?: string;
    label: string;
    newValue: string;
    oldValue?: string | null;
  }>;
  newTier?: string | null;
  supportUrl?: string;
  tempPassword?: string | null;
  username: string;
}): string {
  const changesListHtml = changes
    .map((item) => {
      const oldStr = item.oldValue
        ? `<span style="color:#71717a;text-decoration:line-through;margin-right:6px;">${escapeEmailHtml(item.oldValue)}</span> → `
        : "";
      return `
        <li style="margin-bottom:8px;font-size:13.5px;line-height:1.55;list-style:none;">
          <strong class="mai-strong">${escapeEmailHtml(item.label)} :</strong>
          ${oldStr}<strong class="mai-strong">${escapeEmailHtml(item.newValue)}</strong>
        </li>
      `;
    })
    .join("");

  const tierBlock = newTier
    ? `
      <div class="mai-box" style="background-color:#fafafa;border:1px solid #e4e4e7;border-radius:12px;padding:16px;text-align:center;margin:18px 0;">
        ${renderEmailBadge(`Forfait actuel : ${newTier}`, "neutral")}
        <p class="mai-muted" style="font-size:12.5px;color:#71717a;margin:8px 0 0 0;">
          Vos droits et quotas associés sont effectifs immédiatement.
        </p>
      </div>
    `
    : "";

  const passwordBlock = tempPassword
    ? renderEmailCallout({
        html: `<strong>Mot de passe temporaire :</strong> <code style="font-family:monospace;font-size:14px;padding:2px 6px;border-radius:4px;border:1px solid #e4e4e7;">${escapeEmailHtml(tempPassword)}</code><br><span style="font-size:12px;color:#52525b;">Modifiez-le dès votre prochaine connexion dans vos paramètres.</span>`,
        tone: "warning",
      })
    : "";

  const bodyHtml = `
    <p style="margin-top:0;">Bonjour <strong class="mai-strong">${escapeEmailHtml(username)}</strong>,</p>
    <p>Un administrateur de la plateforme <strong class="mai-strong">mAI</strong> a mis à jour votre compte :</p>
    <div class="mai-box" style="background-color:#fafafa;border:1px solid #e4e4e7;border-radius:12px;padding:16px 18px;margin:18px 0;">
      <ul style="margin:0;padding:0;">${changesListHtml}</ul>
    </div>
    ${tierBlock}
    ${passwordBlock}
    ${renderEmailCallout({
      html: "<strong>Prise d'effet immédiate :</strong> ces modifications s'appliquent dès maintenant à l'ensemble de vos services mAI.",
      tone: "info",
    })}
    <p class="mai-muted" style="font-size:12.5px;color:#71717a;margin-top:20px;margin-bottom:0;">
      En cas de question, contactez notre <a href="${escapeEmailHtml(supportUrl)}" style="color:inherit;text-decoration:underline;">centre d'assistance</a>.
    </p>
  `;

  return renderMinimalistEmailLayout({
    badge: "Compte",
    bodyHtml,
    title: "Mise à jour de votre compte mAI",
  });
}

export function renderAccountSecurityAlertEmailHtml({
  newEmail,
  supportUrl = "https://m-ai.fr/site/support",
  username,
}: {
  newEmail: string;
  supportUrl?: string;
  username: string;
}): string {
  const bodyHtml = `
    <p style="margin-top:0;">Bonjour <strong class="mai-strong">${escapeEmailHtml(username)}</strong>,</p>
    <p>L'adresse e-mail associée à votre compte <strong class="mai-strong">mAI</strong> a été modifiée par un administrateur :</p>
    ${renderEmailCallout({
      html: `Nouvelle adresse e-mail enregistrée : <strong>${escapeEmailHtml(newEmail)}</strong>`,
      tone: "danger",
    })}
    <p style="margin-bottom:0;">
      Si vous n'êtes pas à l'origine de ce changement, contactez immédiatement notre équipe via le
      <a href="${escapeEmailHtml(supportUrl)}" style="color:#dc2626;font-weight:600;text-decoration:underline;">centre d'assistance mAI</a>.
    </p>
  `;

  return renderMinimalistEmailLayout({
    badge: "Alerte de sécurité",
    badgeTone: "danger",
    bodyHtml,
    title: "Modification d'adresse e-mail",
  });
}

export function renderQuotaResetEmailHtml({
  badgeLabel,
  messageText,
  title,
  username,
}: {
  badgeLabel: string;
  messageText: string;
  title: string;
  username: string;
}): string {
  const bodyHtml = `
    <p style="margin-top:0;">Bonjour <strong class="mai-strong">${escapeEmailHtml(username)}</strong>,</p>
    <p>${messageText}</p>
    <div class="mai-box" style="background-color:#fafafa;border:1px solid #e4e4e7;border-radius:12px;padding:18px;text-align:center;margin:20px 0;">
      ${renderEmailBadge(badgeLabel, "success")}
      <p class="mai-muted" style="font-size:12.5px;color:#71717a;margin:10px 0 0 0;">
        Vos crédits, tokens hebdomadaires et clés d'API sont de nouveau disponibles.
      </p>
    </div>
    <p class="mai-muted" style="font-size:12px;color:#71717a;margin-bottom:0;">
      Vous recevez ce message car les notifications de gestion de quotas sont activées sur votre profil mAI.
    </p>
  `;

  return renderMinimalistEmailLayout({
    badge: "Quotas",
    badgeTone: "success",
    bodyHtml,
    title,
  });
}

export function renderDigestEmailHtml({
  appUrl,
  items,
  unsubUrl,
}: {
  appUrl: string;
  items: Array<{ body?: string | null; title: string }>;
  unsubUrl: string;
}): string {
  const count = items.length;
  const listHtml = items
    .map(
      (item) => `
      <li style="padding:10px 0;border-bottom:1px solid #e4e4e7;list-style:none;">
        <div class="mai-strong" style="font-weight:600;color:#09090b;font-size:14px;">${escapeEmailHtml(item.title)}</div>
        ${
          item.body
            ? `<div class="mai-muted" style="color:#52525b;font-size:13px;margin-top:3px;">${escapeEmailHtml(item.body.slice(0, 140))}</div>`
            : ""
        }
      </li>`
    )
    .join("");

  const bodyHtml = `
    <p style="margin-top:0;">Voici votre récapitulatif d'activité récente sur <strong class="mai-strong">mAI</strong> :</p>
    <div class="mai-box" style="background-color:#fafafa;border:1px solid #e4e4e7;border-radius:12px;padding:6px 16px;margin:18px 0;">
      <ul style="margin:0;padding:0;">${listHtml}</ul>
    </div>
    ${renderEmailButton({ href: `${appUrl.replace(/\/$/, "")}/`, label: "Ouvrir mAI" })}
    <p class="mai-muted" style="margin:14px 0 0 0;font-size:12px;text-align:center;color:#71717a;">
      <a href="${escapeEmailHtml(unsubUrl)}" style="color:inherit;text-decoration:underline;">Se désinscrire du récapitulatif e-mail</a>
    </p>
  `;

  return renderMinimalistEmailLayout({
    badge: "Récapitulatif",
    bodyHtml,
    subtitle: `${count} notification${count > 1 ? "s" : ""} non lue${count > 1 ? "s" : ""}`,
    title: "Votre récapitulatif mAI",
  });
}

export function renderNewsletterEmailHtml({
  badge = "Annonce",
  badgeTone = "neutral",
  ctaText,
  ctaUrl,
  customHtml,
  subject,
  textContent,
  username,
}: {
  badge?: string;
  badgeTone?: EmailTone;
  ctaText?: string;
  ctaUrl?: string;
  customHtml?: string;
  subject: string;
  textContent: string;
  username: string;
}): string {
  if (customHtml && customHtml.trim().length > 0) {
    return customHtml.replace(/\{\{username\}\}/g, escapeEmailHtml(username));
  }

  const formattedContent = escapeEmailHtml(textContent)
    .replace(/\{\{username\}\}/g, escapeEmailHtml(username))
    .replace(/\n\n/g, '</p><p style="margin:0 0 16px 0;">')
    .replace(/\n/g, "<br>");

  const ctaSection =
    ctaText && ctaUrl
      ? renderEmailButton({ href: ctaUrl, label: `${ctaText} →` })
      : "";

  const bodyHtml = `
    <p style="margin-top:0;font-weight:600;" class="mai-strong">Bonjour ${escapeEmailHtml(username)},</p>
    <div><p style="margin:0 0 16px 0;">${formattedContent}</p></div>
    ${ctaSection}
  `;

  return renderMinimalistEmailLayout({
    badge,
    badgeTone,
    bodyHtml,
    footerSubtitle: "Actualités & Informations Plateforme",
    title: subject,
  });
}
