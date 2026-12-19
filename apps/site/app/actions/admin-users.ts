"use server";

import { neon } from "@neondatabase/serverless";
import bcrypt from "bcryptjs";
import { sendHtmlEmail } from "@/lib/email";
import {
  renderAccountSecurityAlertEmailHtml,
  renderAccountUpdateEmailHtml,
} from "@/lib/email-templates";
import { getSessionIdentity } from "@/lib/session-auth";
import { isAdminUser } from "@/app/actions/support-utils";

export type UserTier = "Free" | "Plus" | "Pro" | "Max";

export interface UpdateUserAdminParams {
  userId: number | string;
  tier?: UserTier;
  username?: string;
  email?: string;
  phone?: string | null;
  password?: string;
  notify?: boolean;
  reason?: string;
}

export interface UserChangeItem {
  label: string;
  oldValue?: string | null;
  newValue: string;
  icon?: string;
}

export interface UpdateUserAdminResult {
  success: boolean;
  changes: UserChangeItem[];
  user?: {
    id: number;
    username: string;
    email: string;
    tier: string;
    phone: string | null;
    is_blocked: boolean;
  };
  error?: string;
  emailSent?: boolean;
}

function buildAccountUpdateEmailHtml(params: {
  username: string;
  changes: UserChangeItem[];
  newTier?: string | null;
  tempPassword?: string | null;
}) {
  return renderAccountUpdateEmailHtml(params);
}

function buildAccountSecurityAlertEmailHtml(params: {
  username: string;
  oldEmail: string;
  newEmail: string;
}) {
  return renderAccountSecurityAlertEmailHtml({
    newEmail: params.newEmail,
    username: params.username,
  });
}

/**
 * Hachage bcrypt (coût 10). Aucun repli PBKDF2 : l'ancien `$pbkdf2$…` n'était
 * vérifiable par aucun flux de connexion, verrouillant les comptes réinitialisés.
 *
 * Audit des comptes éventuellement touchés :
 *   SELECT id::text, email FROM users WHERE password_hash LIKE '$pbkdf2$%';
 */
async function hashPassword(plainText: string): Promise<string> {
  const hash = await bcrypt.hash(plainText, 10);
  if (!(typeof hash === "string" && hash.startsWith("$2"))) {
    throw new Error(
      "Hachage bcrypt invalide : modification du mot de passe annulée."
    );
  }
  return hash;
}

export async function updateUserByAdmin(params: UpdateUserAdminParams): Promise<UpdateUserAdminResult> {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    return { success: false, changes: [], error: "DATABASE_URL non configurée." };
  }

  const sql = neon(dbUrl);

  // Garde d'accès: réservé à l'administrateur (identité dérivée de la session signée)
  const identity = await getSessionIdentity();
  if (!identity) {
    return { success: false, changes: [], error: "Authentification requise." };
  }
  const adminRows = await sql`SELECT email FROM users WHERE id::text = ${identity.userId}::text LIMIT 1`;
  if (!isAdminUser(String(adminRows[0]?.email || ""))) {
    return { success: false, changes: [], error: "Accès réservé à l'administrateur." };
  }

  const userRows = await sql`
    SELECT id, username, email, tier, phone, is_blocked, created_at
    FROM users
    WHERE id::text = ${String(params.userId)}
       OR LOWER(username) = ${String(params.userId).toLowerCase().trim().replace(/^@/, '')}
       OR LOWER(email) = ${String(params.userId).toLowerCase().trim()}
    LIMIT 1;
  `;

  if (userRows.length === 0) {
    return { success: false, changes: [], error: `Utilisateur "${params.userId}" introuvable.` };
  }

  const user = userRows[0] as any;
  const changes: UserChangeItem[] = [];

  let targetTier: UserTier | null = null;
  if (params.tier) {
    const normalized = (params.tier.charAt(0).toUpperCase() + params.tier.slice(1).toLowerCase()) as UserTier;
    if (!['Free', 'Plus', 'Pro', 'Max'].includes(normalized)) {
      return { success: false, changes: [], error: `Plan "${params.tier}" invalide.` };
    }
    if (normalized!== (user.tier || 'Free')) {
      targetTier = normalized;
      changes.push({
        label: "Plan d'abonnement",
        oldValue: user.tier || "Free",
        newValue: normalized,
        icon: "",
      });
    }
  }

  let targetUsername: string | null = null;
  if (params.username) {
    const cleanU = String(params.username).toLowerCase().trim().replace(/^@/, '').replace(/[^a-z0-9_]/g, '');
    if (cleanU.length < 2) {
      return { success: false, changes: [], error: "Le nom d'utilisateur doit faire au moins 2 caractères." };
    }
    if (cleanU!== user.username) {
      const existing = await sql`SELECT id FROM users WHERE LOWER(username) = ${cleanU} AND id!= ${user.id} LIMIT 1;`;
      if (existing.length > 0) {
        return { success: false, changes: [], error: `Le nom d'utilisateur "${cleanU}" est déjà pris.` };
      }
      targetUsername = cleanU;
      changes.push({
        label: "Nom d'utilisateur",
        oldValue: `@${user.username}`,
        newValue: `@${cleanU}`,
        icon: "",
      });
    }
  }

  let targetEmail: string | null = null;
  if (params.email) {
    const cleanE = String(params.email).toLowerCase().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanE)) {
      return { success: false, changes: [], error: "Format d'adresse e-mail invalide." };
    }
    if (cleanE!== user.email.toLowerCase()) {
      const existing = await sql`SELECT id FROM users WHERE LOWER(email) = ${cleanE} AND id!= ${user.id} LIMIT 1;`;
      if (existing.length > 0) {
        return { success: false, changes: [], error: `L'adresse e-mail "${cleanE}" est déjà utilisée.` };
      }
      targetEmail = cleanE;
      changes.push({
        label: "Adresse e-mail",
        oldValue: user.email,
        newValue: cleanE,
        icon: "",
      });
    }
  }

  let targetPhone: string | null | undefined = undefined;
  if (params.phone!== undefined) {
    const cleanP = params.phone? String(params.phone).trim(): null;
    if (cleanP!== (user.phone || null)) {
      targetPhone = cleanP;
      changes.push({
        label: "Numéro de téléphone",
        oldValue: user.phone || "Non renseigné",
        newValue: cleanP || "Supprimé",
        icon: "",
      });
    }
  }

  let targetHash: string | null = null;
  if (params.password) {
    if (params.password.length < 6) {
      return { success: false, changes: [], error: "Le mot de passe doit comporter au moins 6 caractères." };
    }
    try {
      targetHash = await hashPassword(params.password);
    } catch (err) {
      console.error("[admin-users] hachage bcrypt impossible:", err);
      return {
        success: false,
        changes: [],
        error: "Impossible de définir ce mot de passe. Réessayez.",
      };
    }
    changes.push({
      label: "Mot de passe",
      oldValue: "••••••••",
      newValue: "Nouveau mot de passe défini par l'administrateur",
      icon: "",
    });
  }

  if (changes.length === 0) {
    return {
      success: true,
      changes: [],
      user,
      error: "Aucune modification à appliquer.",
    };
  }

  // Application en base de données
  if (targetTier) {
    await sql`UPDATE users SET tier = ${targetTier} WHERE id = ${user.id};`;
    const TIER_REQUEST_LIMITS: Record<string, number> = { Free: 500, Plus: 1500, Pro: 3000, Max: 10000 };
    const reqLimit = TIER_REQUEST_LIMITS[targetTier] || 500;
    await sql`
      UPDATE mprojects_api_keys
      SET plan = ${targetTier}, max_limit = ${reqLimit}
      WHERE user_id = ${user.id}::text OR user_id = ${user.username} OR user_id = ${user.email};
    `.catch(() => {});
  }

  if (targetUsername) {
    await sql`UPDATE users SET username = ${targetUsername} WHERE id = ${user.id};`;
    await sql`
      UPDATE profiles
      SET display_name = ${targetUsername}
      WHERE user_id = ${user.id} AND (display_name IS NULL OR display_name = ${user.username});
    `.catch(() => {});
    await sql`
      UPDATE mprojects_api_keys
      SET user_id = ${targetUsername}
      WHERE user_id = ${user.username};
    `.catch(() => {});
  }

  if (targetEmail) {
    await sql`UPDATE users SET email = ${targetEmail} WHERE id = ${user.id};`;
  }

  if (targetPhone!== undefined) {
    await sql`UPDATE users SET phone = ${targetPhone} WHERE id = ${user.id};`;
  }

  if (targetHash) {
    await sql`UPDATE users SET password_hash = ${targetHash} WHERE id = ${user.id};`;
  }

  // Journalisation d'audit
  const auditReason = params.reason || `Modification via Server Action: ${changes.map((c) => c.label).join(', ')}`;
  await sql`
    INSERT INTO user_account_actions (user_id, action, reason)
    VALUES (${user.id}::text, 'update', ${auditReason});
  `.catch(() => {});

  // Envoi email confirmation
  let emailSent = false;
  if (params.notify!== false) {
    const notifyRecipient = targetEmail || user.email;
    const emailHtml = buildAccountUpdateEmailHtml({
      username: targetUsername || user.username,
      changes,
      newTier: targetTier || (changes.some((c) => c.label.includes('Plan'))? targetTier: null),
      tempPassword: params.password || null,
    });

    try {
      emailSent = await sendHtmlEmail(
        notifyRecipient,
        targetTier
? `Votre compte mAI a été mis à niveau (${targetTier})`
: "Mise à jour des informations de votre compte mAI",
        emailHtml
      );
    } catch (err: any) {
      console.error(`Erreur notification e-mail à ${notifyRecipient}:`, err?.message || err);
    }

    if (targetEmail && targetEmail!== user.email && user.email) {
      try {
        await sendHtmlEmail(
          user.email,
          "Alerte de sécurité: modification de votre adresse e-mail mAI",
          buildAccountSecurityAlertEmailHtml({
            username: user.username,
            oldEmail: user.email,
            newEmail: targetEmail,
          })
        );
      } catch (err: any) {
        console.error(`Erreur notification sécurité à l'ancienne adresse ${user.email}:`, err?.message || err);
      }
    }
  }

  const updatedUserRows = await sql`
    SELECT id, username, email, tier, phone, is_blocked, created_at
    FROM users
    WHERE id = ${user.id}
    LIMIT 1;
  `;

  return {
    success: true,
    changes,
    user: (updatedUserRows[0] as any) || user,
    emailSent,
  };
}
