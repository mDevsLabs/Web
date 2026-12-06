import "server-only";

/**
 * Accès aux réglages du jeu BLACKLINE.
 *
 * Une seule table, une seule ligne par compte : la lecture et l'écriture
 * passent par `userId`, jamais par un identifiant fourni par le client.
 *
 * LE SERVEUR FAIT FOI
 *
 * Les réglages enregistrés remplacent intégralement ceux du jeu : le client
 * envoie l'ensemble, le serveur le normalise et l'écrit. Une lecture renvoie
 * toujours un objet (éventuellement vide) — jamais `null` — pour que l'appelant
 * n'ait pas à traiter un cas particulier.
 */

import { eq } from "drizzle-orm";
import { normalizeBlacklineSettings } from "@/lib/blackline/settings";
import { dbReady, getDb } from "@/lib/db/queries";
import { blacklineSettings } from "@/lib/db/schema";

/**
 * Les réglages enregistrés du compte.
 *
 * Une ligne absente n'est pas une erreur : elle signifie « le compte n'a
 * encore rien enregistré », et le jeu utilisera ses réglages locaux. La
 * ligne est donc créée à la lecture, comme pour les autres réglages — un compte qui
 * arrive sur /blackline a une ligne même s'il n'a jamais touché aux
 * réglages.
 */
export async function getBlacklineSettings(
  userId: string
): Promise<Record<string, unknown>> {
  // LECTURE SEULE : un GET ne crée ni ne modifie rien (cf. sécurité, F-6).
  // La création/maj de la ligne se fait par `saveBlacklineSettings`
  // (upsert `onConflictDoUpdate`) ou `ensureBlacklineSettingsRow`.
  await dbReady();
  const db = getDb();
  const [existant] = await db
    .select()
    .from(blacklineSettings)
    .where(eq(blacklineSettings.userId, userId))
    .limit(1);
  return normalizeBlacklineSettings(existant?.settings);
}

/**
 * Crée la ligne vide du compte si elle n'existe pas (`ON CONFLICT DO NOTHING`).
 * Distincte de la lecture : appelée explicitement sur les chemins qui
 * préparent une écriture, jamais par `getBlacklineSettings`.
 */
export async function ensureBlacklineSettingsRow(
  userId: string
): Promise<void> {
  await dbReady();
  const db = getDb();
  await db
    .insert(blacklineSettings)
    .values({ userId })
    .onConflictDoNothing({ target: blacklineSettings.userId });
}

/**
 * Remplace les réglages du compte.
 *
 * L'objet reçu est NORMALISÉ avant écriture : les clés illisibles sont
 * ignorées, les nombres bornés, les énumérations ramenées à une valeur
 * connue. La base ne contient donc jamais un réglage que le jeu refuserait.
 */
export async function saveBlacklineSettings(
  userId: string,
  settings: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const normalises = normalizeBlacklineSettings(settings);
  await dbReady();
  const db = getDb();
  const [row] = await db
    .insert(blacklineSettings)
    .values({ settings: normalises, userId })
    .onConflictDoUpdate({
      set: { settings: normalises, updatedAt: new Date() },
      target: blacklineSettings.userId,
    })
    .returning();
  return normalizeBlacklineSettings(row?.settings);
}
