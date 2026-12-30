import "server-only";

import { bumpAccountTokenVersion } from "@/lib/auth/account-state";
import { getTierRank } from "@/lib/auth/plan";
import { revokeAllCliSessionsAfterAccountChange } from "@/lib/code/cli-session-service";
import { dbReady, getRawClient } from "@/lib/db/queries/connection";
import { invalidatePersistedTierAsync } from "@/lib/db/users";
import type { VerificationBillingSummary } from "@/lib/email/templates";
import {
  freezeMayAccountOnDowngrade,
  unfreezeMayAccountOnUpgrade,
} from "@/lib/may/quota";
import { sendVerificationEmail } from "@/lib/site/email";
import {
  type BillingProfileInput,
  formatTierBillingLabel,
  type StoredBillingProfile,
} from "@/lib/site/pricing-checkout";
import { trySignRefreshedToken } from "./session";
import type { AuthActionResult } from "./types";

type PlanTierLabel = "Free" | "Plus" | "Pro" | "Max";

class PlanActionError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function normalizePlanTierLabel(tier?: string | null): PlanTierLabel | null {
  const lower = (tier || "").trim().toLowerCase();
  if (lower === "free" || lower === "gratuit") return "Free";
  if (lower === "plus") return "Plus";
  if (lower === "pro") return "Pro";
  if (lower === "max") return "Max";
  return null;
}

function isUndefinedTableError(error: unknown): boolean {
  const err = error as { code?: unknown; cause?: { code?: unknown } } | null;
  const code = err?.code ?? err?.cause?.code;
  return code === "42P01";
}

function readEnvUpgradeCodes(): Record<string, PlanTierLabel> {
  const map: Record<string, PlanTierLabel> = {};
  const entries: [string | undefined, PlanTierLabel][] = [
    [process.env.MAI_PLUS_CODE || process.env.PLUS_CODE, "Plus"],
    [process.env.MAI_PRO_CODE || process.env.PRO_CODE, "Pro"],
    [process.env.MAI_MAX_CODE || process.env.MAX_CODE, "Max"],
  ];
  for (const [raw, tier] of entries) {
    const clean = raw?.trim().toUpperCase();
    if (clean) {
      map[clean] = tier;
    }
  }
  return map;
}

type SqlQueryRunner = NonNullable<ReturnType<typeof getRawClient>>;

async function runInSqlTransaction<T>(
  sql: SqlQueryRunner,
  fn: (tx: SqlQueryRunner) => Promise<T>
): Promise<T> {
  const maybeBegin = (
    sql as unknown as {
      begin?: (cb: (tx: SqlQueryRunner) => Promise<T>) => Promise<T>;
    }
  ).begin;
  // BUG-12 : jamais d'exécution non transactionnelle en repli silencieux.
  if (typeof maybeBegin !== "function") {
    throw new PlanActionError(
      "service_unavailable",
      "Transactions SQL indisponibles : opération de forfait refusée."
    );
  }
  return await maybeBegin.call(sql, fn);
}

type UpdatedUserRow = {
  avatar_url?: string | null;
  email: string;
  id: string;
  phone?: string | null;
  tier?: string | null;
  username: string;
};

async function updateUserTierRow(
  runner: SqlQueryRunner,
  params: {
    email?: string;
    preventDowngrade?: boolean;
    tier: PlanTierLabel;
    userId: string;
  }
): Promise<UpdatedUserRow | null> {
  // BUG-11 : verrou de ligne FOR UPDATE pour empêcher toute course de
  // rétrogradation concurrente (ex. upgrade Max vs rachat Plus).
  let lockedRows = await runner<UpdatedUserRow[]>`
    SELECT id::text AS id, email, username, phone, avatar_url, tier
    FROM users
    WHERE id::text = ${params.userId}::text
    FOR UPDATE
  `;
  if (lockedRows.length === 0) {
    const cleanEmail = (params.email || "").trim().toLowerCase();
    if (cleanEmail) {
      const byEmail = await runner<UpdatedUserRow[]>`
        SELECT id::text AS id, email, username, phone, avatar_url, tier
        FROM users
        WHERE email IS NOT NULL AND LOWER(email) = ${cleanEmail}
        FOR UPDATE
      `;
      if (byEmail.length > 1) {
        throw new PlanActionError(
          "ambiguous_user",
          "Plusieurs comptes correspondent à cette adresse e-mail."
        );
      }
      lockedRows = byEmail;
    }
  }
  const locked = lockedRows[0];
  if (!locked) {
    return null;
  }

  if (params.preventDowngrade) {
    const currentTier = normalizePlanTierLabel(locked.tier);
    if (currentTier && getTierRank(params.tier) < getTierRank(currentTier)) {
      throw new PlanActionError(
        "downgrade_refused",
        `Ce code débloque le forfait ${params.tier}, inférieur à votre forfait actuel (${currentTier}).`
      );
    }
  }

  const updated = await runner<UpdatedUserRow[]>`
    UPDATE users
    SET tier = ${params.tier}
    WHERE id::text = ${locked.id}::text
    RETURNING id::text AS id, email, username, phone, avatar_url, tier
  `;
  return updated[0] ?? null;
}

/**
 * Forfait ACTUEL du compte, lu sur l'ID canonique. Sert à refuser une
 * rétrogradation : un code ne fait que monter dans l'ordre
 * Free < Plus < Pro < Max.
 */
async function readCurrentTier(
  runner: SqlQueryRunner,
  userId: string
): Promise<PlanTierLabel | null> {
  const rows = await runner<{ tier: string | null }[]>`
    SELECT tier FROM users WHERE id::text = ${userId}::text LIMIT 1
  `;
  return rows[0] ? normalizePlanTierLabel(rows[0].tier) : null;
}

async function upsertBillingProfile(
  runner: SqlQueryRunner,
  params: {
    billing: BillingProfileInput;
    tier: PlanTierLabel;
    userId: string;
  }
): Promise<void> {
  const b = params.billing;
  const priceLabel = formatTierBillingLabel(params.tier, b.currency);
  await runner`
    INSERT INTO subscription_billing_profiles (
      user_id, full_name, contact_email, phone, company, tax_id,
      address_line_1, address_line_2, postal_code, city, country,
      currency, payment_method, last_plan, last_price_label, updated_at
    ) VALUES (
      ${params.userId}::text,
      ${b.fullName},
      ${b.contactEmail},
      ${b.phone || null},
      ${b.company || null},
      ${b.taxId || null},
      ${b.addressLine1},
      ${b.addressLine2 || null},
      ${b.postalCode},
      ${b.city},
      ${b.country || "France"},
      ${b.currency || "EUR"},
      'code',
      ${params.tier},
      ${priceLabel},
      NOW()
    )
    ON CONFLICT (user_id) DO UPDATE SET
      full_name = EXCLUDED.full_name,
      contact_email = EXCLUDED.contact_email,
      phone = EXCLUDED.phone,
      company = EXCLUDED.company,
      tax_id = EXCLUDED.tax_id,
      address_line_1 = EXCLUDED.address_line_1,
      address_line_2 = EXCLUDED.address_line_2,
      postal_code = EXCLUDED.postal_code,
      city = EXCLUDED.city,
      country = EXCLUDED.country,
      currency = EXCLUDED.currency,
      payment_method = 'code',
      last_plan = EXCLUDED.last_plan,
      last_price_label = EXCLUDED.last_price_label,
      updated_at = NOW()
  `;
}

function buildEmailBillingSummary(
  tier: PlanTierLabel,
  billing?: BillingProfileInput | null
): VerificationBillingSummary | undefined {
  if (!billing) return undefined;
  return {
    addressLine1: billing.addressLine1,
    addressLine2: billing.addressLine2 || undefined,
    city: billing.city,
    company: billing.company || undefined,
    country: billing.country,
    currency: billing.currency,
    fullName: billing.fullName,
    paymentMethod: "Code",
    phone: billing.phone || undefined,
    postalCode: billing.postalCode,
    priceLabel: formatTierBillingLabel(tier, billing.currency),
    taxId: billing.taxId || undefined,
  };
}

export async function readBillingProfileForUser(
  userId: string
): Promise<StoredBillingProfile | null> {
  if (!userId) return null;
  await dbReady();
  const sql = getRawClient();
  if (!sql) return null;

  type BillingRow = {
    address_line_1: string;
    address_line_2: string | null;
    city: string;
    company: string | null;
    contact_email: string;
    country: string;
    currency: string;
    full_name: string;
    last_plan: string | null;
    last_price_label: string | null;
    payment_method: string;
    phone: string | null;
    postal_code: string;
    tax_id: string | null;
    updated_at: Date | string | null;
  };

  try {
    const rows = await sql<BillingRow[]>`
      SELECT address_line_1, address_line_2, city, company, contact_email,
             country, currency, full_name, last_plan, last_price_label,
             payment_method, phone, postal_code, tax_id, updated_at
      FROM subscription_billing_profiles
      WHERE user_id = ${userId}::text
      LIMIT 1
    `;
    const row = rows[0];
    if (!row) return null;
    return {
      addressLine1: row.address_line_1,
      addressLine2: row.address_line_2 ?? "",
      city: row.city,
      company: row.company ?? "",
      contactEmail: row.contact_email,
      country: row.country || "France",
      currency: row.currency === "USD" ? "USD" : "EUR",
      fullName: row.full_name,
      lastPlan: row.last_plan,
      lastPriceLabel: row.last_price_label,
      paymentMethod: "code",
      phone: row.phone ?? "",
      postalCode: row.postal_code,
      taxId: row.tax_id ?? "",
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    };
  } catch (err) {
    if (!isUndefinedTableError(err)) {
      console.warn(
        "[auth] lecture subscription_billing_profiles impossible:",
        err instanceof Error ? err.message : err
      );
    }
    return null;
  }
}

async function enqueueTierOutbox(
  sql: SqlQueryRunner,
  params: {
    action: "freeze_may" | "invalidate_tier_cache" | "unfreeze_may";
    error: unknown;
    tier: PlanTierLabel;
    userId: string;
  }
): Promise<boolean> {
  const message =
    params.error instanceof Error ? params.error.message : String(params.error);
  console.error(`[auth] Échec ${params.action}, mise en outbox:`, {
    error: message,
    tier: params.tier,
    userId: params.userId,
  });
  try {
    await sql`
      INSERT INTO tier_change_outbox (user_id, target_tier, action, last_error, status)
      VALUES (${params.userId}::text, ${params.tier}, ${params.action}, ${message.slice(0, 500)}, 'pending')
    `;
    return true;
  } catch (outboxErr) {
    console.error(
      "[auth] Impossible d'enregistrer dans tier_change_outbox:",
      outboxErr instanceof Error ? outboxErr.message : outboxErr
    );
    return false;
  }
}

async function syncApiKeysPlanInTx(
  runner: SqlQueryRunner,
  userId: string,
  tier: PlanTierLabel
): Promise<void> {
  await runner`
    UPDATE mprojects_api_keys SET plan = ${tier} WHERE user_id = ${userId}::text
  `;
}

async function finalizeTierChange(params: {
  billing?: BillingProfileInput | null;
  notifyUpgradeEmail: boolean;
  sql: SqlQueryRunner;
  tier: PlanTierLabel;
  user: UpdatedUserRow;
}): Promise<AuthActionResult> {
  // F-07 / BUG-12 : invalidation du cache local + Redis ; si échec, outbox durable.
  try {
    await invalidatePersistedTierAsync(params.user.id);
  } catch (cacheErr) {
    await enqueueTierOutbox(params.sql, {
      action: "invalidate_tier_cache",
      error: cacheErr,
      tier: params.tier,
      userId: params.user.id,
    });
  }

  // Cycle de vie May : gel immédiat sur retour Free, dégel sur réabonnement.
  // Tout échec est journalisé et placé dans `tier_change_outbox` (BUG-12).
  if (params.tier === "Free") {
    try {
      await freezeMayAccountOnDowngrade(params.user.id);
    } catch (freezeErr) {
      await enqueueTierOutbox(params.sql, {
        action: "freeze_may",
        error: freezeErr,
        tier: params.tier,
        userId: params.user.id,
      });
    }
  } else {
    try {
      await unfreezeMayAccountOnUpgrade(params.user.id);
    } catch (unfreezeErr) {
      await enqueueTierOutbox(params.sql, {
        action: "unfreeze_may",
        error: unfreezeErr,
        tier: params.tier,
        userId: params.user.id,
      });
    }
  }

  if (params.notifyUpgradeEmail && params.user.email) {
    const billingSummary = buildEmailBillingSummary(
      params.tier,
      params.billing
    );
    await sendVerificationEmail(
      params.user.email,
      "",
      "subscription_unlocked",
      {
        billing: billingSummary,
        tier: params.tier,
        username: params.user.username,
      }
    ).catch((mailErr) => {
      console.warn(
        "[auth] envoi email remerciements souscription:",
        mailErr instanceof Error ? mailErr.message : mailErr
      );
    });

    const billingEmail = params.billing?.contactEmail?.trim();
    if (
      billingEmail &&
      billingEmail.toLowerCase() !== params.user.email.trim().toLowerCase()
    ) {
      await sendVerificationEmail(billingEmail, "", "subscription_unlocked", {
        billing: billingSummary,
        tier: params.tier,
        username: params.billing?.fullName || params.user.username,
      }).catch(() => {});
    }
  }

  // Un changement de forfait (montée comme descente) incrémente la version de
  // session : l'ancien jeton portait `payload.tier`, qui ne doit plus décider
  // quoi que ce soit. Le jeton retourné porte la nouvelle version.
  const tokenVersion =
    (await bumpAccountTokenVersion(params.user.id)) ?? undefined;
  await revokeAllCliSessionsAfterAccountChange(params.user.id);

  const token = await trySignRefreshedToken({
    avatarUrl: params.user.avatar_url,
    email: params.user.email,
    id: params.user.id,
    phone: params.user.phone,
    tier: params.tier,
    tokenVersion,
    username: params.user.username,
  });

  return {
    success: true,
    tier: params.tier,
    ...(token ? { token } : {}),
  };
}

/**
 * Active un code d'upgrade (Plus, Pro ou Max) directement sur Neon PostgreSQL,
 * avec repli vers les variables d'environnement.
 */
export async function redeemUpgradeCodeForUser(params: {
  billing?: BillingProfileInput | null;
  code: string;
  email?: string;
  userId: string;
}): Promise<AuthActionResult> {
  const inputCode = (params.code || "").trim().toUpperCase();
  if (!inputCode) {
    return {
      code: "invalid_request",
      error: "Saisissez un code.",
      success: false,
    };
  }

  await dbReady();
  const sql = getRawClient();
  if (!sql) {
    return {
      code: "service_unavailable",
      error: "Service momentanément indisponible.",
      success: false,
    };
  }

  type CodeRow = {
    expires_at: Date | string | null;
    id: number;
    is_active: boolean;
    max_uses: number | string | null;
    tier: string;
    uses_count: number | string | null;
  };

  let codeRow: CodeRow | null = null;
  let hasRedemptionsTable = true;

  // 1. Recherche dans la table `subscription_codes` de Neon
  try {
    const rows = await sql<CodeRow[]>`
      SELECT id, code, tier, max_uses, uses_count, is_active, expires_at
      FROM subscription_codes
      WHERE UPPER(code) = UPPER(${inputCode})
      LIMIT 1
    `;
    codeRow = rows[0] ?? null;
  } catch (err) {
    if (!isUndefinedTableError(err)) {
      console.warn(
        "[auth] lecture subscription_codes impossible, bascule repli:",
        err instanceof Error ? err.message : err
      );
    }
  }

  if (codeRow) {
    const matchedCodeId = codeRow.id;
    if (!codeRow.is_active) {
      return {
        code: "invalid_code",
        error: "Ce code d'abonnement est désactivé.",
        success: false,
      };
    }

    if (codeRow.expires_at && new Date(codeRow.expires_at) < new Date()) {
      return {
        code: "invalid_code",
        error: "Ce code d'abonnement a expiré.",
        success: false,
      };
    }

    const maxUses = Number(codeRow.max_uses ?? 0);
    const usesCount = Number(codeRow.uses_count ?? 0);
    if (maxUses > 0 && usesCount >= maxUses) {
      return {
        code: "invalid_code",
        error: "Ce code a atteint son quota maximal d'utilisations.",
        success: false,
      };
    }

    const targetTier = normalizePlanTierLabel(codeRow.tier);
    if (!targetTier || targetTier === "Free") {
      return {
        code: "invalid_code",
        error: "Ce code ne correspond à aucun forfait payant valide.",
        success: false,
      };
    }

    // Un code ne RÉTROGRADE jamais : un compte Max saisissant un code Plus
    // perdait ses avantages par une simple saisie.
    const currentTier = await readCurrentTier(sql, params.userId);
    if (currentTier && getTierRank(targetTier) < getTierRank(currentTier)) {
      return {
        code: "downgrade_refused",
        error: `Ce code débloque le forfait ${targetTier}, inférieur à votre forfait actuel (${currentTier}).`,
        success: false,
      };
    }

    // La table de rachats porte la contrainte UNIQUE(code_id, user_id) : son
    // absence (base non migrée) est le seul cas où l'insertion n'est pas
    // possible.
    try {
      await sql`SELECT 1 FROM subscription_code_redemptions LIMIT 1`;
    } catch (err) {
      if (isUndefinedTableError(err)) {
        hasRedemptionsTable = false;
      }
    }

    let updatedUser: UpdatedUserRow | null = null;
    try {
      updatedUser = await runInSqlTransaction(sql, async (tx) => {
        // Le RACHAT est inséré d'abord : la contrainte UNIQUE(code_id,
        // user_id) départage deux requêtes concurrentes du même compte avant
        // que le compteur d'utilisation ne soit incrémenté. L'ordre inverse
        // (compteur puis journal) consommait deux usages pour un seul rachat.
        if (hasRedemptionsTable) {
          const rachat = await tx<{ id: number }[]>`
            INSERT INTO subscription_code_redemptions (code_id, user_id)
            VALUES (${matchedCodeId}, ${params.userId}::text)
            ON CONFLICT DO NOTHING
            RETURNING id
          `;
          if (rachat.length === 0) {
            throw new PlanActionError(
              "already_redeemed",
              "Vous avez déjà débloqué votre forfait avec ce code."
            );
          }
        }

        const claim = await tx<{ id: number }[]>`
          UPDATE subscription_codes
          SET uses_count = COALESCE(uses_count, 0) + 1,
              is_active = CASE
                WHEN COALESCE(max_uses, 0) > 0
                  AND COALESCE(uses_count, 0) + 1 >= max_uses
                THEN FALSE
                ELSE is_active
              END
          WHERE id = ${matchedCodeId}
            AND is_active = TRUE
            AND (
              COALESCE(max_uses, 0) <= 0
              OR COALESCE(uses_count, 0) < max_uses
            )
            AND (expires_at IS NULL OR expires_at > NOW())
          RETURNING id
        `;
        if (claim.length === 0) {
          throw new PlanActionError(
            "invalid_code",
            "Ce code a atteint son quota maximal d'utilisations."
          );
        }

        const userRow = await updateUserTierRow(tx, {
          email: params.email,
          preventDowngrade: true,
          tier: targetTier,
          userId: params.userId,
        });
        if (!userRow) {
          throw new PlanActionError(
            "user_not_found",
            "Compte utilisateur introuvable."
          );
        }

        // BUG-12 : clés API et profil de facturation dans la transaction principale.
        await syncApiKeysPlanInTx(tx, userRow.id || params.userId, targetTier);
        if (params.billing) {
          await upsertBillingProfile(tx, {
            billing: params.billing,
            tier: targetTier,
            userId: userRow.id || params.userId,
          });
        }

        return userRow;
      });
    } catch (err) {
      if (err instanceof PlanActionError) {
        return { code: err.code, error: err.message, success: false };
      }
      throw err;
    }

    return finalizeTierChange({
      billing: params.billing,
      notifyUpgradeEmail: true,
      sql,
      tier: targetTier,
      user: updatedUser,
    });
  }

  // 2. Repli vers les variables d'environnement Next.js.
  //
  // Tolérance TRANSITOIRE : ces codes n'ont ni plafond ni date d'expiration, et
  // ils sont donc journalisés comme les autres (un rachat par compte) au lieu
  // d'être utilisables indéfiniment sans trace. La cible reste la table
  // `subscription_codes`.
  const envTier = readEnvUpgradeCodes()[inputCode] ?? null;
  if (envTier) {
    const currentTier = await readCurrentTier(sql, params.userId);
    if (currentTier && getTierRank(envTier) < getTierRank(currentTier)) {
      return {
        code: "downgrade_refused",
        error: `Ce code débloque le forfait ${envTier}, inférieur à votre forfait actuel (${currentTier}).`,
        success: false,
      };
    }

    let updatedUser: UpdatedUserRow | null = null;
    try {
      updatedUser = await runInSqlTransaction(sql, async (tx) => {
        const rachat = await tx<{ id: number }[]>`
          INSERT INTO subscription_code_redemptions (code_id, user_id, code_label)
          VALUES (NULL, ${params.userId}::text, ${inputCode}::text)
          ON CONFLICT DO NOTHING
          RETURNING id
        `;
        if (rachat.length === 0) {
          throw new PlanActionError(
            "already_redeemed",
            "Vous avez déjà débloqué votre forfait avec ce code."
          );
        }
        const userRow = await updateUserTierRow(tx, {
          email: params.email,
          preventDowngrade: true,
          tier: envTier,
          userId: params.userId,
        });
        // BUG-11 : lever dans la transaction pour annuler le rachat si introuvable.
        if (!userRow) {
          throw new PlanActionError(
            "user_not_found",
            "Compte utilisateur introuvable."
          );
        }
        // BUG-12 : clés API et profil de facturation dans la transaction principale.
        await syncApiKeysPlanInTx(tx, userRow.id || params.userId, envTier);
        if (params.billing) {
          await upsertBillingProfile(tx, {
            billing: params.billing,
            tier: envTier,
            userId: userRow.id || params.userId,
          });
        }
        return userRow;
      });
    } catch (err) {
      if (err instanceof PlanActionError) {
        return { code: err.code, error: err.message, success: false };
      }
      throw err;
    }

    return finalizeTierChange({
      billing: params.billing,
      notifyUpgradeEmail: true,
      sql,
      tier: envTier,
      user: updatedUser,
    });
  }

  return {
    code: "invalid_code",
    error: "Code invalide ou expiré.",
    success: false,
  };
}

/**
 * Repasse un utilisateur au forfait Free sur simple confirmation, sans code.
 */
export async function downgradeUserToFree(params: {
  email?: string;
  userId: string;
}): Promise<AuthActionResult> {
  await dbReady();
  const sql = getRawClient();
  if (!sql) {
    return {
      code: "service_unavailable",
      error: "Service momentanément indisponible.",
      success: false,
    };
  }

  const updatedUser = await runInSqlTransaction(sql, async (tx) => {
    const row = await updateUserTierRow(tx, {
      email: params.email,
      tier: "Free",
      userId: params.userId,
    });
    if (!row) {
      return null;
    }
    await syncApiKeysPlanInTx(tx, row.id || params.userId, "Free");
    return row;
  });

  if (!updatedUser) {
    return {
      code: "user_not_found",
      error: "Compte utilisateur introuvable.",
      success: false,
    };
  }

  return finalizeTierChange({
    notifyUpgradeEmail: false,
    sql,
    tier: "Free",
    user: updatedUser,
  });
}

/**
 * R-08c : Point de mutation unique pour tout changement de forfait initié par
 * un administrateur. Garantit la synchronisation `mprojects_api_keys.plan`,
 * l'invalidation du cache de forfait (local + Redis), le gel/dégel May et
 * l'incrément atomique de `token_version`.
 */
export async function applyAdminTierChange(params: {
  email?: string;
  tier: PlanTierLabel;
  userId: string;
}): Promise<AuthActionResult> {
  await dbReady();
  const sql = getRawClient();
  if (!sql) {
    return {
      code: "service_unavailable",
      error: "Service momentanément indisponible.",
      success: false,
    };
  }

  const updatedUser = await runInSqlTransaction(sql, async (tx) => {
    const row = await updateUserTierRow(tx, {
      email: params.email,
      tier: params.tier,
      userId: params.userId,
    });
    if (!row) {
      return null;
    }
    await syncApiKeysPlanInTx(tx, row.id || params.userId, params.tier);
    return row;
  });

  if (!updatedUser) {
    return {
      code: "user_not_found",
      error: "Compte utilisateur introuvable.",
      success: false,
    };
  }

  return finalizeTierChange({
    notifyUpgradeEmail: false,
    sql,
    tier: params.tier,
    user: updatedUser,
  });
}
