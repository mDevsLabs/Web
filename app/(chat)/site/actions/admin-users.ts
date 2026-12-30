"use server";

import { type NeonQueryFunction, neon } from "@neondatabase/serverless";
import bcrypt from "bcryptjs";
import { bumpAccountTokenVersion } from "@/lib/auth/account-state";
import { isAdminUser } from "@/lib/auth/admin-policy";
import { BCRYPT_ROUNDS } from "@/lib/auth/password-hashing";
import { checkPasswordPolicy } from "@/lib/auth/password-policy";
import { applyAdminTierChange } from "@/lib/auth/server/plans";
import { revokeAllCliSessionsAfterAccountChange } from "@/lib/code/cli-session-service";
import {
  renderAccountSecurityAlertEmailHtml,
  renderAccountUpdateEmailHtml,
} from "@/lib/email/templates";
import { sendHtmlEmail } from "@/lib/site/email";
import { getSessionIdentityStrict } from "@/lib/site/session-auth";

export type UserTier = "Free" | "Plus" | "Pro" | "Max";

const AUDIT_REASON_MAX_LENGTH = 500;

export interface UpdateUserAdminParams {
  email?: string;
  notify?: boolean;
  password?: string;
  phone?: string | null;
  reason?: string;
  tier?: UserTier;
  userId: number | string;
  username?: string;
}

export interface UserChangeItem {
  icon?: string;
  label: string;
  newValue: string;
  oldValue?: string | null;
}

export interface UpdateUserAdminResult {
  changes: UserChangeItem[];
  emailSent?: boolean;
  error?: string;
  success: boolean;
  user?: {
    id: number;
    username: string;
    email: string;
    tier: string;
    phone: string | null;
    is_blocked: boolean;
  };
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
 * Hache un mot de passe d'administration avec bcrypt (coût partagé
 * `BCRYPT_ROUNDS`, comme le parcours de connexion `lib/auth/server-auth.ts`).
 *
 * POURQUOI plus de repli PBKDF2 : l'ancien repli produisait
 * `$pbkdf2$<sel>$<hash>` que AUCUN code de vérification du dépôt ne savait
 * lire (`bcrypt.compare` renvoie `false`). Un utilisateur dont le mot de passe
 * était réinitialisé par ce chemin restait verrouillé définitivement.
 *
 * Échec du hachage = échec explicite : on n'écrit jamais un hash inutilisable.
 *
 * Audit des comptes éventuellement touchés par l'ancien repli :
 *   SELECT id::text, email, username FROM users
 *   WHERE password_hash LIKE '$pbkdf2$%';
 * Ces comptes doivent recevoir un nouveau mot de passe (via cette même action
 * d'administration), qui écrira cette fois un hash bcrypt vérifiable.
 */
async function hashPassword(
  plainText: string,
  sqlClient?: NeonQueryFunction<false, false>
): Promise<string> {
  // Déporte le calcul bcrypt coûteux sur PostgreSQL (`pgcrypto`) quand dispo,
  // avec repli identique sur `bcrypt.hash(plainText, BCRYPT_ROUNDS)`.
  if (sqlClient) {
    try {
      const rows = (await sqlClient`
        SELECT crypt(${plainText}, gen_salt('bf', ${BCRYPT_ROUNDS})) AS hash
      `) as Array<{ hash?: unknown }>;
      const pgHash = rows[0]?.hash;
      if (typeof pgHash === "string" && pgHash.startsWith("$2")) {
        return pgHash;
      }
    } catch {
      // Repli transparent vers bcryptjs ci-dessous si pgcrypto est absent.
    }
  }
  const hash = await bcrypt.hash(plainText, BCRYPT_ROUNDS);
  if (!(typeof hash === "string" && hash.startsWith("$2"))) {
    throw new Error(
      "Hachage bcrypt invalide : modification du mot de passe annulée."
    );
  }
  return hash;
}

export async function updateUserByAdmin(
  params: UpdateUserAdminParams
): Promise<UpdateUserAdminResult> {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    return {
      changes: [],
      error: "DATABASE_URL non configurée.",
      success: false,
    };
  }

  const sql = neon(dbUrl);

  // Garde d'accès: réservé à l'administrateur (vérification stricte Postgres)
  const identity = await getSessionIdentityStrict();
  if (!identity) {
    return { changes: [], error: "Authentification requise.", success: false };
  }
  // `to_jsonb` tolère l'absence de la colonne `role` (table `users` non
  // versionnée par Drizzle) : rôle, e-mail et UUID sont évalués par la même
  // politique fail-closed que le reste de l'administration.
  const adminRows = await sql`
    SELECT email, to_jsonb(users)->>'role' AS role
    FROM users WHERE id::text = ${identity.userId}::text LIMIT 1
  `;
  const admin = adminRows[0] as { email?: string | null; role?: string | null };
  if (
    !isAdminUser({
      email: String(admin?.email || ""),
      role: admin?.role ?? null,
      userId: identity.userId,
    })
  ) {
    return {
      changes: [],
      error: "Accès réservé à l'administrateur.",
      success: false,
    };
  }

  const userRows = await sql`
    SELECT id, username, email, tier, phone, is_blocked, created_at
    FROM users
    WHERE id::text = ${String(params.userId)}
       OR LOWER(username) = ${String(params.userId).toLowerCase().trim().replace(/^@/, "")}
       OR LOWER(email) = ${String(params.userId).toLowerCase().trim()}
    ORDER BY (id::text = ${String(params.userId)}) DESC, id
    LIMIT 1;
  `;

  if (userRows.length === 0) {
    return {
      changes: [],
      error: `Utilisateur "${params.userId}" introuvable.`,
      success: false,
    };
  }

  const user = userRows[0] as any;
  const changes: UserChangeItem[] = [];

  let targetTier: UserTier | null = null;
  if (params.tier) {
    const normalized = (params.tier.charAt(0).toUpperCase() +
      params.tier.slice(1).toLowerCase()) as UserTier;
    if (!["Free", "Plus", "Pro", "Max"].includes(normalized)) {
      return {
        changes: [],
        error: `Plan "${params.tier}" invalide.`,
        success: false,
      };
    }
    if (normalized !== (user.tier || "Free")) {
      targetTier = normalized;
      changes.push({
        icon: "",
        label: "Plan d'abonnement",
        newValue: normalized,
        oldValue: user.tier || "Free",
      });
    }
  }

  let targetUsername: string | null = null;
  if (params.username) {
    const cleanU = String(params.username)
      .toLowerCase()
      .trim()
      .replace(/^@/, "")
      .replace(/[^a-z0-9_]/g, "");
    if (cleanU.length < 2) {
      return {
        changes: [],
        error: "Le nom d'utilisateur doit faire au moins 2 caractères.",
        success: false,
      };
    }
    if (cleanU !== user.username) {
      const existing =
        await sql`SELECT id FROM users WHERE LOWER(username) = ${cleanU} AND id!= ${user.id} LIMIT 1;`;
      if (existing.length > 0) {
        return {
          changes: [],
          error: `Le nom d'utilisateur "${cleanU}" est déjà pris.`,
          success: false,
        };
      }
      targetUsername = cleanU;
      changes.push({
        icon: "",
        label: "Nom d'utilisateur",
        newValue: `@${cleanU}`,
        oldValue: `@${user.username}`,
      });
    }
  }

  let targetEmail: string | null = null;
  if (params.email) {
    const cleanE = String(params.email).toLowerCase().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanE)) {
      return {
        changes: [],
        error: "Format d'adresse e-mail invalide.",
        success: false,
      };
    }
    if (cleanE !== user.email.toLowerCase()) {
      const existing =
        await sql`SELECT id FROM users WHERE LOWER(email) = ${cleanE} AND id!= ${user.id} LIMIT 1;`;
      if (existing.length > 0) {
        return {
          changes: [],
          error: `L'adresse e-mail "${cleanE}" est déjà utilisée.`,
          success: false,
        };
      }
      targetEmail = cleanE;
      changes.push({
        icon: "",
        label: "Adresse e-mail",
        newValue: cleanE,
        oldValue: user.email,
      });
    }
  }

  let targetPhone: string | null | undefined;
  if (params.phone !== undefined) {
    const cleanP = params.phone ? String(params.phone).trim() : null;
    if (cleanP !== (user.phone || null)) {
      targetPhone = cleanP;
      changes.push({
        icon: "",
        label: "Numéro de téléphone",
        newValue: cleanP || "Supprimé",
        oldValue: user.phone || "Non renseigné",
      });
    }
  }

  let cleanedReason = "";
  if (params.reason !== undefined) {
    cleanedReason = String(params.reason).trim();
    if (cleanedReason.length > AUDIT_REASON_MAX_LENGTH) {
      return {
        changes: [],
        error: `Le motif ne doit pas dépasser ${AUDIT_REASON_MAX_LENGTH} caractères.`,
        success: false,
      };
    }
  }

  let targetHash: string | null = null;
  if (params.password !== undefined && params.password !== "") {
    const passwordError = checkPasswordPolicy(params.password);
    if (passwordError) {
      return {
        changes: [],
        error: passwordError,
        success: false,
      };
    }
    try {
      targetHash = await hashPassword(params.password, sql);
    } catch (err) {
      console.error("[admin-users] hachage bcrypt impossible:", err);
      return {
        changes: [],
        error: "Impossible de définir ce mot de passe. Réessayez.",
        success: false,
      };
    }
    changes.push({
      icon: "",
      label: "Mot de passe",
      newValue:
        "Réinitialisé par l'administrateur — modifiez-le dès votre prochaine connexion",
      oldValue: "••••••••",
    });
  }

  if (changes.length === 0) {
    return {
      changes: [],
      error: "Aucune modification à appliquer.",
      success: true,
      user,
    };
  }

  // Application en base de données
  if (targetTier) {
    // R-08c : toute mutation de `users.tier` passe par `lib/auth/server/plans.ts`
    // (mise à jour `mprojects_api_keys.plan`, invalidation cache local + Redis,
    // gel/dégel May et incrément `token_version`).
    const tierOutcome = await applyAdminTierChange({
      email: user.email,
      tier: targetTier,
      userId: String(user.id),
    });
    if (!tierOutcome.success) {
      return {
        changes: [],
        error: tierOutcome.error || "Impossible de mettre à jour le forfait.",
        success: false,
      };
    }
  }

  if (targetUsername) {
    await sql`UPDATE users SET username = ${targetUsername} WHERE id = ${user.id};`;
    await sql`
      UPDATE profiles
      SET display_name = ${targetUsername}
      WHERE user_id = ${user.id} AND (display_name IS NULL OR display_name = ${user.username});
    `.catch(() => {});
  }

  if (targetEmail) {
    await sql`UPDATE users SET email = ${targetEmail} WHERE id = ${user.id};`;
  }

  if (targetPhone !== undefined) {
    await sql`UPDATE users SET phone = ${targetPhone} WHERE id = ${user.id};`;
  }

  if (targetHash) {
    await sql`UPDATE users SET password_hash = ${targetHash} WHERE id = ${user.id};`;
  }

  if (targetHash || targetEmail || targetUsername) {
    // Un identifiant imposé par un administrateur doit fermer les sessions
    // ouvertes : sans incrément de `token_version` (et publication Redis), le
    // porteur d'un jeton volé gardait l'accès jusqu'à son expiration.
    await bumpAccountTokenVersion(String(user.id));
    await revokeAllCliSessionsAfterAccountChange(String(user.id));
  }

  // Journalisation d'audit (motif borné à AUDIT_REASON_MAX_LENGTH)
  const auditReason =
    cleanedReason ||
    `Modification via Server Action: ${changes.map((c) => c.label).join(", ")}`.slice(
      0,
      AUDIT_REASON_MAX_LENGTH
    );
  await sql`
    INSERT INTO user_account_actions (user_id, action, reason)
    VALUES (${user.id}::text, 'update', ${auditReason});
  `.catch(() => {});

  // Envoi email confirmation (le mot de passe n'est jamais transmis en clair)
  let emailSent = false;
  if (params.notify !== false) {
    const notifyRecipient = targetEmail || user.email;
    const emailHtml = buildAccountUpdateEmailHtml({
      changes,
      newTier:
        targetTier ||
        (changes.some((c) => c.label.includes("Plan")) ? targetTier : null),
      tempPassword: null,
      username: targetUsername || user.username,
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
      console.error(
        `Erreur notification e-mail à ${notifyRecipient}:`,
        err?.message || err
      );
    }

    if (targetEmail && targetEmail !== user.email && user.email) {
      try {
        await sendHtmlEmail(
          user.email,
          "Alerte de sécurité: modification de votre adresse e-mail mAI",
          buildAccountSecurityAlertEmailHtml({
            newEmail: targetEmail,
            oldEmail: user.email,
            username: user.username,
          })
        );
      } catch (err: any) {
        console.error(
          `Erreur notification sécurité à l'ancienne adresse ${user.email}:`,
          err?.message || err
        );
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
    changes,
    emailSent,
    success: true,
    user: (updatedUserRows[0] as any) || user,
  };
}
