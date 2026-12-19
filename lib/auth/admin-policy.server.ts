import "server-only";

import { getRawClient } from "@/lib/db/queries/connection";
import { isAdminUser } from "./admin-policy";

export type ResolvedAdminIdentity = {
  email: string | null;
  isAdmin: boolean;
  role: string | null;
  userId: string | null;
};

/**
 * Résout l'identité d'administration complète en interrogeant `users.role` en
 * base si les allowlists d'environnement ne suffisent pas.
 *
 * `to_jsonb(users)->>'role'` tolère l'absence éventuelle de la colonne `role`
 * (la table `users` n'est pas versionnée par Drizzle). Fail-closed : en cas
 * d'erreur base, seule la politique d'allowlist est retenue.
 */
export async function resolveAdminIdentity(params: {
  email?: string | null;
  role?: string | null;
  userId?: string | null;
}): Promise<ResolvedAdminIdentity> {
  const email = params.email?.trim().toLowerCase() || null;
  const userId = params.userId?.trim() || null;

  if (
    params.role !== undefined ||
    isAdminUser({ email, role: params.role ?? null, userId })
  ) {
    return {
      email,
      isAdmin: isAdminUser({ email, role: params.role ?? null, userId }),
      role: params.role ?? null,
      userId,
    };
  }

  let role: string | null = null;
  if (userId) {
    try {
      const sql = getRawClient();
      if (sql) {
        const rows = await sql<{ role: string | null }[]>`
          SELECT to_jsonb(users)->>'role' AS role
          FROM users
          WHERE id::text = ${userId}::text
          LIMIT 1
        `;
        role = rows[0]?.role ?? null;
      }
    } catch {
      // Fail-closed : aucune élévation en cas d'indisponibilité Postgres.
      role = null;
    }
  }

  return {
    email,
    isAdmin: isAdminUser({ email, role, userId }),
    role,
    userId,
  };
}

/** Raccourci booléen : le compte est-il administrateur (allowlists ou `users.role`) ? */
export async function isResolvedAdminUser(params: {
  email?: string | null;
  role?: string | null;
  userId?: string | null;
}): Promise<boolean> {
  const resolved = await resolveAdminIdentity(params);
  return resolved.isAdmin;
}
