/**
 * Politique d'administration — source unique.
 *
 * L'administration était déterminée par une adresse e-mail personnelle codée
 * en dur dans `support-utils.ts`, tandis que la revalidation du cache lisait
 * `MAI_ADMIN_EMAILS`/`ADMIN_EMAILS`. Deux politiques pour une seule décision :
 * changer d'administrateur demandait de modifier et redéployer du code, et une
 * compromission de cette boîte donnait l'administration sans autre barrière.
 *
 * Trois sources, dans cet ordre :
 *
 *  1. un RÔLE en base (`users.role = 'admin'`), lié à l'UUID et non à l'e-mail ;
 *  2. l'allowlist d'e-mails `MAI_ADMIN_EMAILS` / `ADMIN_EMAILS` ;
 *  3. l'allowlist d'identifiants `MAI_ADMIN_USER_IDS` / `ADMIN_USER_IDS`.
 *
 * Fail-closed : si le rôle n'est pas `admin` et que les allowlists sont vides,
 * PERSONNE n'est administrateur. Une valeur illisible ne promeut jamais.
 *
 * Module pur (aucun `server-only`, aucun accès base) : il est partagé par les
 * Server Actions, la route de revalidation et des composants client. Côté
 * client, les variables d'environnement ne sont pas disponibles : le résultat
 * n'y est qu'une indication d'affichage, le serveur reste l'autorité.
 */

export type AdminIdentity = {
  email?: string | null;
  /** Valeur de `users.role` lorsqu'elle est connue de l'appelant. */
  role?: string | null;
  /** Identité canonique (`users.id`), jamais un pseudonyme. */
  userId?: string | null;
};

function envValue(name: string): string | undefined {
  if (typeof process === "undefined" || !process.env) return undefined;
  return process.env[name];
}

function parseList(...values: Array<string | undefined>): string[] {
  const entries = new Set<string>();
  for (const raw of values) {
    if (!raw) continue;
    for (const part of raw.split(",")) {
      const clean = part.trim().toLowerCase();
      if (clean) entries.add(clean);
    }
  }
  return [...entries];
}

export function getAdminEmails(): string[] {
  return parseList(envValue("MAI_ADMIN_EMAILS"), envValue("ADMIN_EMAILS"));
}

export function getAdminUserIds(): string[] {
  return parseList(envValue("MAI_ADMIN_USER_IDS"), envValue("ADMIN_USER_IDS"));
}

export function isAdminRole(role?: string | null): boolean {
  return (role ?? "").trim().toLowerCase() === "admin";
}

/**
 * Un administrateur est-il reconnu ?
 *
 * Accepte une adresse seule (compatibilité des appels existants) ou une
 * identité complète. Sans rôle `admin` ni correspondance dans une allowlist
 * non vide, la réponse est `false`.
 */
export function isAdminUser(identity?: string | AdminIdentity | null): boolean {
  const admin: AdminIdentity =
    typeof identity === "string" ? { email: identity } : (identity ?? {});

  if (isAdminRole(admin.role)) {
    return true;
  }

  const email = (admin.email ?? "").trim().toLowerCase();
  if (email && getAdminEmails().includes(email)) {
    return true;
  }

  const userId = (admin.userId ?? "").trim().toLowerCase();
  if (userId && getAdminUserIds().includes(userId)) {
    return true;
  }

  return false;
}

/**
 * Boîte qui reçoit les notifications d'administration (nouveau ticket, réponse
 * d'un utilisateur). `SUPPORT_ADMIN_EMAIL` reste prioritaire : c'est un choix
 * opérationnel explicite, distinct des droits d'accès. Aucune adresse
 * personnelle n'est devinée : sans configuration, l'appelant saute l'envoi.
 */
export function getSupportAdminEmail(): string | null {
  const explicit = envValue("SUPPORT_ADMIN_EMAIL")?.trim();
  if (explicit) return explicit;
  return getAdminEmails()[0] ?? null;
}
