import "server-only";

import { bumpAccountTokenVersion } from "@/lib/auth/account-state";
import { getTierRank } from "@/lib/auth/plan";
import { MAI_API_URL } from "@/lib/constants";
import { dbReady, getRawClient } from "@/lib/db/queries/connection";
import { invalidatePersistedTierAsync } from "@/lib/db/users";
import { sendVerificationEmail } from "@/lib/site/email";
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
  if (typeof maybeBegin === "function") {
    return await maybeBegin.call(sql, fn);
  }
  return await fn(sql);
}

type UpdatedUserRow = {
  avatar_url?: string | null;
  email: string;
  id: string;
  phone?: string | null;
  username: string;
};

async function updateUserTierRow(
  runner: SqlQueryRunner,
  params: { email?: string; tier: PlanTierLabel; userId: string }
): Promise<UpdatedUserRow | null> {
  const byId = await runner<UpdatedUserRow[]>`
    UPDATE users
    SET tier = ${params.tier}
    WHERE id::text = ${params.userId}::text
    RETURNING id::text AS id, email, username, phone, avatar_url
  `;
  if (byId.length > 0) {
    return byId[0];
  }

  const cleanEmail = (params.email || "").trim().toLowerCase();
  if (cleanEmail) {
    const byEmail = await runner<UpdatedUserRow[]>`
      UPDATE users
      SET tier = ${params.tier}
      WHERE email IS NOT NULL AND LOWER(email) = ${cleanEmail}
      RETURNING id::text AS id, email, username, phone, avatar_url
    `;
    if (byEmail.length > 0) {
      return byEmail[0];
    }
  }

  return null;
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

async function finalizeTierChange(params: {
  notifyUpgradeEmail: boolean;
  sql: SqlQueryRunner;
  tier: PlanTierLabel;
  user: UpdatedUserRow;
}): Promise<AuthActionResult> {
  await params.sql`
    UPDATE mprojects_api_keys SET plan = ${params.tier} WHERE user_id = ${params.user.id}::text
  `.catch(() => {});

  // F-07 : invalider le cache de forfait local et Redis dès la mutation.
  await invalidatePersistedTierAsync(params.user.id);

  if (params.notifyUpgradeEmail && params.user.email) {
    await sendVerificationEmail(
      params.user.email,
      "",
      "subscription_unlocked",
      {
        tier: params.tier,
        username: params.user.username,
      }
    ).catch((mailErr) => {
      console.warn(
        "[auth] envoi email remerciements souscription:",
        mailErr instanceof Error ? mailErr.message : mailErr
      );
    });
  }

  // Un changement de forfait (montée comme descente) incrémente la version de
  // session : l'ancien jeton portait `payload.tier`, qui ne doit plus décider
  // quoi que ce soit. Le jeton retourné porte la nouvelle version.
  const tokenVersion =
    (await bumpAccountTokenVersion(params.user.id)) ?? undefined;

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
 * avec repli vers les variables d'environnement puis vers le backend Val Town
 * durant la phase de transition.
 */
export async function redeemUpgradeCodeForUser(params: {
  code: string;
  email?: string;
  sessionToken?: string;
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
      error: "Base de données indisponible.",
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
          tier: targetTier,
          userId: params.userId,
        });
        if (!userRow) {
          throw new PlanActionError(
            "user_not_found",
            "Compte utilisateur introuvable."
          );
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
        return updateUserTierRow(tx, {
          email: params.email,
          tier: envTier,
          userId: params.userId,
        });
      });
    } catch (err) {
      if (err instanceof PlanActionError) {
        return { code: err.code, error: err.message, success: false };
      }
      throw err;
    }

    if (!updatedUser) {
      return {
        code: "user_not_found",
        error: "Compte utilisateur introuvable.",
        success: false,
      };
    }

    return finalizeTierChange({
      notifyUpgradeEmail: true,
      sql,
      tier: envTier,
      user: updatedUser,
    });
  }

  // 3. Repli transitoire vers Val Town si le code n'est configuré que là-bas
  const upstreamBase = (process.env.MAI_API_URL || MAI_API_URL || "").trim();
  if (params.sessionToken && upstreamBase) {
    try {
      const upstreamRes = await fetch(`${upstreamBase}/verify-code`, {
        body: JSON.stringify({ code: inputCode }),
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${params.sessionToken}`,
          "Content-Type": "application/json",
        },
        method: "POST",
        signal: AbortSignal.timeout(10_000),
      });

      const upstreamData = (await upstreamRes.json().catch(() => null)) as {
        error?: unknown;
        success?: unknown;
        tier?: unknown;
        token?: unknown;
      } | null;

      if (upstreamRes.ok && upstreamData?.success) {
        const resolvedTier =
          normalizePlanTierLabel(
            typeof upstreamData.tier === "string" ? upstreamData.tier : null
          ) ?? "Plus";
        // F-08 : refuser toute rétrogradation même sur le chemin amont,
        // invalider le cache de forfait, incrémenter token_version et réémettre
        // un jeton signé avec la nouvelle version.
        const currentTier = await readCurrentTier(sql, params.userId);
        if (
          currentTier &&
          getTierRank(resolvedTier) < getTierRank(currentTier)
        ) {
          return {
            code: "downgrade_refused",
            error: `Ce code débloque le forfait ${resolvedTier}, inférieur à votre forfait actuel (${currentTier}).`,
            success: false,
          };
        }

        const updatedUser = await updateUserTierRow(sql, {
          email: params.email,
          tier: resolvedTier,
          userId: params.userId,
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
          tier: resolvedTier,
          user: updatedUser,
        });
      }

      if (
        upstreamRes.status >= 400 &&
        upstreamRes.status < 500 &&
        typeof upstreamData?.error === "string" &&
        upstreamData.error.trim()
      ) {
        return {
          code: "invalid_code",
          error: upstreamData.error,
          success: false,
        };
      }
    } catch {
      // Val Town injoignable : on renvoie simplement l'échec standard ci-dessous.
    }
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
      error: "Base de données indisponible.",
      success: false,
    };
  }

  const updatedUser = await updateUserTierRow(sql, {
    email: params.email,
    tier: "Free",
    userId: params.userId,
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
