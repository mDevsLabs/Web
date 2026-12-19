/**
 * Nom affiché lu dans Vibe, replié sur `QuizzlyProfile.displayName` puis sur le compte mAI.
 *
 * L'écriture met à jour `profiles.display_name` (si Vibe est présent),
 * `QuizzlyProfile.displayName` en repli et l'indicatif Blackline.
 * Le username de connexion (`users.username`) n'est JAMAIS modifié : les mentions,
 * la règle aucun pseudonyme numérique (§6.3) et l'unicité du compte restent intactes.
 */

import "server-only";

import { eq } from "drizzle-orm";
import type { MaiUser } from "@/lib/auth/session";
import { getMaiSessionToken, invalidateMaiUserCache } from "@/lib/auth/session";
import {
  getBlacklineSettings,
  saveBlacklineSettings,
} from "@/lib/blackline/queries";
import { dbReady, getDb } from "@/lib/db/queries";
import { quizzlyProfile } from "@/lib/db/schema";
import { rethrowIfPrerenderError } from "@/lib/next/prerender";
import { normaliserNomAffiche, superposerIndicatif } from "@/lib/quizzly/name";
import { vibeSql } from "@/lib/vibe/server/db";
import { resolveVibeIdentity } from "@/lib/vibe/server/identity";
import {
  columnExists,
  tableExists,
  userIdCast,
} from "@/lib/vibe/server/schema";

export type NomAffiche = {
  avatarUrl: string | null;
  displayName: string;
  username: string;
};

async function lireLigneProfil(
  sql: NonNullable<ReturnType<typeof vibeSql>>,
  userId: string,
  avecProfil: boolean,
  avecAvatar: boolean
) {
  if (avecProfil && avecAvatar) {
    return sql`
      SELECT u.username, u.avatar_url AS user_avatar,
             p.display_name, p.avatar_url AS profile_avatar
      FROM users u
      LEFT JOIN profiles p ON p.user_id::text = u.id::text
      WHERE u.id::text = ${userId}
      LIMIT 1
    `;
  }
  if (avecProfil) {
    return sql`
      SELECT u.username, NULL::text AS user_avatar,
             p.display_name, p.avatar_url AS profile_avatar
      FROM users u
      LEFT JOIN profiles p ON p.user_id::text = u.id::text
      WHERE u.id::text = ${userId}
      LIMIT 1
    `;
  }
  if (avecAvatar) {
    return sql`
      SELECT u.username, u.avatar_url AS user_avatar,
             NULL::text AS display_name, NULL::text AS profile_avatar
      FROM users u
      WHERE u.id::text = ${userId}
      LIMIT 1
    `;
  }
  return sql`
    SELECT u.username, NULL::text AS user_avatar,
           NULL::text AS display_name, NULL::text AS profile_avatar
    FROM users u
    WHERE u.id::text = ${userId}
    LIMIT 1
  `;
}

function repliCompte(
  repli: Pick<MaiUser, "avatarUrl" | "username">
): NomAffiche {
  const username = repli.username?.trim() || "";
  return {
    avatarUrl: repli.avatarUrl || null,
    displayName: username || "Élève",
    username,
  };
}

export async function lireNomAffiche(
  repli: Pick<MaiUser, "avatarUrl" | "username">,
  userIdHote?: string
): Promise<NomAffiche> {
  const secours = repliCompte(repli);
  let nomProfilQuizzly = "";
  if (userIdHote) {
    try {
      await dbReady();
      const [ligneProfil] = await getDb()
        .select({ displayName: quizzlyProfile.displayName })
        .from(quizzlyProfile)
        .where(eq(quizzlyProfile.userId, userIdHote))
        .limit(1);
      if (ligneProfil?.displayName?.trim()) {
        nomProfilQuizzly = ligneProfil.displayName.trim();
      }
    } catch {
      // Repli silencieux si la table ou la colonne n'est pas encore migrée
    }
  }
  const sql = vibeSql();
  if (!sql) {
    return {
      ...secours,
      displayName: nomProfilQuizzly || secours.displayName,
    };
  }
  try {
    const identite = await resolveVibeIdentity();
    if (!identite) {
      return {
        ...secours,
        displayName: nomProfilQuizzly || secours.displayName,
      };
    }
    const avecProfil = await tableExists("profiles");
    const avecAvatar = await columnExists("users", "avatar_url");
    const lignes = await lireLigneProfil(
      sql,
      identite.userId,
      avecProfil,
      avecAvatar
    );
    const ligne = lignes[0] as Record<string, unknown> | undefined;
    if (!ligne) {
      return {
        ...secours,
        displayName: nomProfilQuizzly || secours.displayName,
        username: identite.username || secours.username,
      };
    }
    const texte = (cle: string): string => {
      const brut = ligne[cle];
      return typeof brut === "string" ? brut.trim() : "";
    };
    const username = texte("username") || identite.username || secours.username;
    const avatar =
      texte("user_avatar") || texte("profile_avatar") || secours.avatarUrl;
    return {
      avatarUrl: avatar || null,
      displayName:
        texte("display_name") || nomProfilQuizzly || username || "Élève",
      username,
    };
  } catch (erreur) {
    rethrowIfPrerenderError(erreur);
    console.warn("Quizzly : lecture du nom affiché impossible", erreur);
    return {
      ...secours,
      displayName: nomProfilQuizzly || secours.displayName,
    };
  }
}

async function ecrireDisplayName(
  userId: string,
  nom: string
): Promise<boolean> {
  const sql = vibeSql();
  if (!sql || !(await tableExists("profiles"))) {
    return false;
  }
  const cast = await userIdCast();
  const avecDate = await columnExists("profiles", "updated_at");
  try {
    if (cast === "bigint") {
      const id = Number(userId);
      if (!Number.isSafeInteger(id)) {
        return false;
      }
      if (avecDate) {
        await sql`
          INSERT INTO profiles (user_id, display_name)
          VALUES (${id}, ${nom})
          ON CONFLICT (user_id) DO UPDATE
          SET display_name = ${nom}, updated_at = NOW()
        `;
      } else {
        await sql`
          INSERT INTO profiles (user_id, display_name)
          VALUES (${id}, ${nom})
          ON CONFLICT (user_id) DO UPDATE
          SET display_name = ${nom}
        `;
      }
      return true;
    }
    if (cast === "uuid") {
      if (avecDate) {
        await sql`
          INSERT INTO profiles (user_id, display_name)
          VALUES (${userId}::uuid, ${nom})
          ON CONFLICT (user_id) DO UPDATE
          SET display_name = ${nom}, updated_at = NOW()
        `;
      } else {
        await sql`
          INSERT INTO profiles (user_id, display_name)
          VALUES (${userId}::uuid, ${nom})
          ON CONFLICT (user_id) DO UPDATE
          SET display_name = ${nom}
        `;
      }
      return true;
    }
    return false;
  } catch (erreur) {
    console.error("Quizzly : écriture du nom affiché impossible", erreur);
    return false;
  }
}

export async function enregistrerNomAffiche(
  userIdHote: string,
  brut: string
): Promise<{ message: string; ok: false } | { ok: true }> {
  const nom = normaliserNomAffiche(brut);
  if (!nom) {
    return {
      message: "Le nom affiché contient entre 2 et 40 caractères.",
      ok: false,
    };
  }
  const identite = await resolveVibeIdentity();
  let ecritVibe = false;
  if (identite) {
    ecritVibe = await ecrireDisplayName(identite.userId, nom);
  }

  // Repli persistant sur QuizzlyProfile.displayName (sans jamais muter `users.username`,
  // afin de respecter strictement l'invariant d'identité §6.3).
  let ecritQuizzly = false;
  try {
    await dbReady();
    const db = getDb();
    await db
      .insert(quizzlyProfile)
      .values({ displayName: nom, userId: userIdHote })
      .onConflictDoUpdate({
        set: { displayName: nom, updatedAt: new Date() },
        target: quizzlyProfile.userId,
      });
    ecritQuizzly = true;
  } catch (erreur) {
    console.warn(
      "Quizzly : écriture displayName sur profil impossible",
      erreur
    );
  }

  if (!ecritVibe && !ecritQuizzly) {
    if (!identite) {
      return {
        message: "Le profil Vibe de ce compte est introuvable.",
        ok: false,
      };
    }
    return {
      message: "Le profil Vibe n'est pas disponible sur cette instance.",
      ok: false,
    };
  }

  try {
    const reglages = await getBlacklineSettings(userIdHote);
    await saveBlacklineSettings(userIdHote, superposerIndicatif(reglages, nom));
  } catch (erreur) {
    console.error("Quizzly : indicatif Blackline non recopié", erreur);
  }

  try {
    const token = await getMaiSessionToken();
    if (token) {
      invalidateMaiUserCache(token);
    }
  } catch {
    // Contexte hors requête HTTP
  }

  return { ok: true };
}
