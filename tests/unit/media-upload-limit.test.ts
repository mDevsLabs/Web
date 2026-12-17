import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Garde-fou du plafond d'upload de médias.
 *
 * Deux chiffres doivent rester un seul contrat : la limite que le serveur applique
 * (`MEDIA_UPLOAD_LIMITS_BYTES`, dans `lib/vibe/server/api/backend/config.ts`)
 * et celle que l'interface Vibe promet (`MEDIA_BYTES_PAID`, dans
 * `lib/vibe/services/tierLimits.ts`). Avant cette correction, le client
 * annonçait 1 Go aux payants pendant que `storage.ts` refusait tout ce qui
 * dépassait 50 Mo : l'utilisateur découvrait le vrai plafond en recevant un 413
 * après une validation cliente réussie.
 *
 * Le contrat est vérifié directement sur le source du backend Vibe.
 */

const ROOT = path.resolve(import.meta.dirname, "..", "..");

function source(file: string): string {
  return readFileSync(path.join(ROOT, file), "utf8");
}

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

describe("Plafond d'upload des médias par forfait", () => {
  const config = source("lib/vibe/server/api/backend/config.ts");
  const storage = source("lib/vibe/server/api/backend/storage/routes.ts");

  it("déclare une table de limites dépendante du forfait", () => {
    expect(config).toContain("MEDIA_UPLOAD_LIMITS_BYTES: Record<Tier, number>");
    expect(config).toContain("export function getTierMediaUploadLimitBytes");
  });

  it("accorde 50 Mo en Free et 1 Go aux forfaits payants", () => {
    const table = config.slice(
      config.indexOf("MEDIA_UPLOAD_LIMITS_BYTES: Record<Tier, number>"),
      config.indexOf("getTierMediaUploadLimitBytes")
    );
    expect(table).toContain("Free: 50 * MIB");
    for (const tier of ["Plus", "Pro", "Max"]) {
      expect(table).toContain(`${tier}: GIB`);
    }
  });

  it("retombe sur le forfait le plus strict quand le tier est illisible", () => {
    // `normalizeTier` retourne "Free" pour une valeur inconnue : la limite se
    // réduit, elle ne s'étend jamais. C'est ce qui empêche un JWT muet d'ouvrir
    // le plafond d'un compte Free.
    expect(config).toMatch(
      /MEDIA_UPLOAD_LIMITS_BYTES\[normalizeTier\(tier\)\]/
    );
  });

  it("applique la limite dans le handler d'upload, sans plafond en dur", () => {
    const handler = storage.slice(
      storage.indexOf("const handleUploadFile"),
      storage.indexOf('app.post("/upload-file"')
    );

    expect(handler).toContain("getTierMediaUploadLimitBytes(tier)");
    expect(handler).toContain("file.size > maxFileBytes");
    // Aucun littéral de taille ne doit survivre dans le chemin d'upload : il
    // court-circuiterait la table par forfait.
    expect(handler).not.toMatch(/50\s*\*\s*1024\s*\*\s*1024/);
    expect(handler).not.toMatch(/MAX_FILE_SIZE\s*=\s*\d/);
  });

  it("relit le forfait actuel en base, sans privilège de préfixe", () => {
    const handler = storage.slice(
      storage.indexOf("const handleUploadFile"),
      storage.indexOf('app.post("/upload-file"')
    );
    expect(handler).toContain("SELECT tier, is_blocked FROM users");
    expect(handler).toContain("tier = userRows[0].tier");
    expect(handler).not.toContain("extractTierFromApiKey");
  });

  it("refuse avant toute matérialisation du corps en mémoire", () => {
    // `c.req.parseBody()` et `file.arrayBuffer()` matérialisent tout le corps
    // avant le contrôle de taille. Le handler doit donc lire le flux avec un
    // plafond (`readRequestBodyWithCap`, qui vérifie Content-Length puis
    // annule le flux au dépassement) AVANT de parser le multipart.
    const handler = storage.slice(
      storage.indexOf("const handleUploadFile"),
      storage.indexOf('app.post("/upload-file"')
    );
    expect(handler).toContain("readRequestBodyWithCap");
    expect(handler).not.toContain("c.req.parseBody()");
    expect(handler.indexOf("readRequestBodyWithCap")).toBeLessThan(
      handler.indexOf("parseBoundedMultipart")
    );
    // `file.arrayBuffer()` est acceptable APRÈS `parseBoundedMultipart` : le
    // corps a déjà été lu avec plafond, le `File` provient de ces octets en
    // mémoire. Il est interdit AVANT, car il matérialiserait le flux réseau.
    const parseAt = handler.indexOf("parseBoundedMultipart");
    const fileBytesAt = handler.indexOf("file.arrayBuffer()");
    if (fileBytesAt !== -1) {
      expect(parseAt).toBeLessThan(fileBytesAt);
    }
  });

  it("laisse l'avatar et le Cloud hors du plafond par forfait", () => {
    // Seule la route des médias change de calibre. L'avatar reste à 10 Mo et
    // `/cloud/upload` à 10 Mo, comptabilisé dans le quota de stockage.
    const avatar = storage.slice(
      storage.indexOf("const handleUploadAvatar"),
      storage.indexOf('app.post("/upload-avatar"')
    );
    const cloud = storage.slice(
      storage.indexOf("const handleCloudUpload"),
      storage.indexOf('app.post("/cloud/upload"')
    );
    expect(avatar).toContain("MAX_AVATAR_SIZE = 10 * 1024 * 1024");
    expect(cloud).toContain("MAX_FILE_SIZE = 10 * 1024 * 1024");
    expect(cloud).toContain("getTierStorageLimitBytes(tier)");
  });

  it("aligne la promesse du client Vibe sur la limite du serveur", () => {
    const client = source("lib/vibe/services/tierLimits.ts");
    // Le miroir client doit rester à 1 Go : c'est désormais ce que le serveur
    // applique vraiment. Revenir à 50 Mo ici réintroduirait l'écart inverse.
    expect(client).toContain("MEDIA_BYTES_PAID = 1024 * 1024 * 1024");
    expect(client).toContain("MEDIA_BYTES_FREE = 50 * 1024 * 1024");

    const serverTable = config.slice(
      config.indexOf("MEDIA_UPLOAD_LIMITS_BYTES: Record<Tier, number>"),
      config.indexOf("getTierMediaUploadLimitBytes")
    );
    expect(serverTable).toContain("Free: 50 * MIB");
    expect(serverTable).toContain("Plus: GIB");
  });

  it("garde les sources backend Vibe valides", () => {
    for (const fichier of [
      "lib/vibe/server/api/backend/config.ts",
      "lib/vibe/server/api/backend/storage.ts",
      "lib/vibe/server/api/backend/storage/routes.ts",
    ]) {
      expect(source(fichier).length).toBeGreaterThan(0);
    }
  });

  it("ignore le quota de stockage Cloud, qui n'est pas une taille d'envoi", () => {
    // Les deux grandeurs sont proches en lecture et souvent confondues : l'une
    // borne UN fichier, l'autre le TOTAL stocké (10/20/40/60 Go).
    expect(config).toContain("STORAGE_LIMITS_BYTES");
    expect(config).toContain("getTierStorageLimitBytes");
    expect(config).toContain("getTierMediaUploadLimitBytes");
    expect(GIB).toBe(1024 * MIB);
  });
});
