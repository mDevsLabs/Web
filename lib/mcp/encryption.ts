import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes,
} from "node:crypto";

/**
 * Chiffrement AES-256-GCM des secrets MCP (env, auth, headers), des jetons
 * d'intégration et de l'état OAuth scellé.
 *
 * Quatre règles, toutes testées (tests/unit/mcp-secrets.test.ts) :
 *
 *  1. AUCUN repli implicite sur une autre donnée. La clé vient uniquement de
 *     `MCP_ENCRYPTION_KEY`. Les versions précédentes dérivaient la clé de
 *     `DATABASE_URL` / `POSTGRES_URL` puis, à défaut, d'une constante de
 *     développement codée en dur : quiconque connaissait l'URL de la base (ou
 *     lisait ce dépôt) pouvait déchiffrer les secrets de production. Sans clé
 *     configurée, on ÉCHOUE au lieu de chiffrer avec une clé publique.
 *
 *  2. La clé maîtresse doit avoir AU MOINS 32 octets : une clé courte
 *     (`"secret"`, un mot de passe) n'a pas l'entropie d'une clé AES-256.
 *
 *  3. La clé de chiffrement est DÉRIVÉE PAR CONTEXTE : HKDF-SHA256 de la clé
 *     maîtresse, avec le sel `mai-mcp-v1` et l'information
 *     `server:<serverId>:user:<userId>`. Le même contexte est passé en
 *     `additionalData` (AAD) de GCM. Un ciphertext copié d'une ligne
 *     `McpServerSecret` vers une autre (autre serveur, autre compte) échoue
 *     donc à l'authentification : il n'y a plus d'oracle de substitution.
 *
 *  4. Le format stocké est VERSIONNÉ : `v2.<keyId>.<base64(iv|tag|ciphertext)>`
 *     pour le format à contexte, `mai1.<keyId>.<…>` pour l'ancien, et le
 *     base64 nu pour les valeurs dérivées de `DATABASE_URL` (lisible seulement
 *     si `MCP_ENCRYPTION_ALLOW_LEGACY_DERIVED_KEY=true`). Le `keyId` permet une
 *     rotation sans interruption : la clé courante chiffre, le trousseau
 *     (`MCP_ENCRYPTION_PREVIOUS_KEYS`) déchiffre les valeurs plus anciennes.
 *
 * Le module n'importe rien de Next afin de rester testable en isolation.
 */

const ALGO = "aes-256-gcm";
const IV_LEN = 12;
const TAG_LEN = 16;
const FORMAT_PREFIX = "v2";
const LEGACY_VERSIONED_PREFIX = "mai1";
const DEFAULT_KEY_ID = "v1";

/** Sel HKDF : change de version si la dérivation change. */
const HKDF_SALT = "mai-mcp-v1";
/** Longueur minimale exigée de la clé maîtresse, en octets UTF-8. */
const MIN_KEY_BYTES = 32;
/**
 * Contexte des valeurs qui ne sont rattachées ni à un serveur MCP ni à un
 * compte (jetons d'intégration, état OAuth scellé). Il est figé : le changer
 * rendrait ces valeurs indéchiffrables.
 */
export const DEFAULT_ENCRYPTION_CONTEXT = "mai:vault:global";

/** Contexte d'un secret MCP : lie le ciphertext à SON serveur et à SON compte. */
export function mcpSecretContext({
  serverId,
  userId,
}: {
  serverId: string;
  userId: string;
}): string {
  return `server:${serverId}:user:${userId}`;
}

/** Contexte d'un jeton d'intégration : lié au fournisseur ET au compte. */
export function integrationSecretContext({
  provider,
  userId,
}: {
  provider: string;
  userId: string;
}): string {
  return `integration:${provider}:${userId}`;
}

/** Contexte d'un secret de plugin : lié au plugin ET au compte. */
export function pluginSecretContext({
  pluginId,
  userId,
}: {
  pluginId: string;
  userId: string;
}): string {
  return `plugin:${pluginId}:${userId}`;
}

/**
 * Contexte d'un secret d'installation mAI Tools (utilisateur B).
 * Isolé par couple `(installationId, userId)` : l'auteur A ne peut jamais y
 * accéder, et un ciphertext déplacé vers une autre installation échoue à GCM.
 */
export function appInstallationSecretContext({
  installationId,
  userId,
}: {
  installationId: string;
  userId: string;
}): string {
  return `app_install:${installationId}:user:${userId}`;
}

/**
 * Contexte d'un secret OAuth d'auteur d'application communautaire (auteur A).
 * Strictement séparé des secrets d'installation B.
 */
export function appAuthorSecretContext({
  appId,
  ownerUserId,
}: {
  appId: string;
  ownerUserId: string;
}): string {
  return `app_author:${appId}:owner:${ownerUserId}`;
}

/** Contexte d'un secret TOTP : lié au compte (AAD anti-substitution). */
export function totpSecretContext({ userId }: { userId: string }): string {
  return `totp:${userId}`;
}

/** Contexte d'un état OAuth scellé pour modèle MCP (HKDF + AAD par utilisateur/modèle). */
export function mcpOAuthStateContext({
  templateId,
  userId,
}: {
  templateId: string;
  userId: string;
}): string {
  return `mcp:oauth:state:${templateId}:${userId}`;
}

/** Contexte d'une transaction PKCE/OAuth MCP stockée côté serveur dans Redis. */
export function mcpOAuthTransactionContext({
  nonce,
  templateId,
  userId,
}: {
  nonce: string;
  templateId: string;
  userId: string;
}): string {
  return `mcp:oauth:txn:${nonce}:${templateId}:${userId}`;
}

/** Contexte d'un client DCR (RFC 7591) mis en cache pour un modèle MCP. */
export function mcpOAuthDcrContext({
  redirectUri,
  templateId,
}: {
  redirectUri: string;
  templateId: string;
}): string {
  return `mcp:oauth:dcr:${templateId}:${redirectUri}`;
}

/**
 * Contexte d'une clé API de fournisseur promotionnel (`PromoApiProvider`).
 * Lie le ciphertext à SON fournisseur via HKDF + AAD afin qu'aucune valeur
 * chiffrée ne puisse être rejouée sur un autre fournisseur.
 */
export function promoApiProviderSecretContext({
  providerId,
}: {
  providerId: string;
}): string {
  return `promo_provider:${providerId}`;
}

/** Format d'enveloppe + identifiant de clé + contexte, authentifiés par GCM. */
function aadFor(keyId: string, context: string): Buffer {
  return Buffer.from(`${FORMAT_PREFIX}|${keyId}|${context}`, "utf8");
}

const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export class McpEncryptionConfigError extends Error {
  constructor(
    message = "MCP_ENCRYPTION_KEY absente : le chiffrement des secrets MCP est désactivé. " +
      "Définissez une clé dédiée et versionnée (gestionnaire de secrets) avant de créer ou modifier des secrets MCP."
  ) {
    super(message);
    this.name = "McpEncryptionConfigError";
  }
}

function readEnv(key: string): string | undefined {
  const value = process.env[key]?.trim();
  return value ? value : undefined;
}

/** Lit la clé maîtresse brute, en refusant une entropie insuffisante. */
function readMasterKey(material: string): Buffer {
  const key = Buffer.from(material, "utf8");
  if (key.length < MIN_KEY_BYTES) {
    throw new McpEncryptionConfigError(
      `MCP_ENCRYPTION_KEY trop courte (${key.length} octets) : ${MIN_KEY_BYTES} octets au minimum sont exigés. ` +
        "Générez une clé aléatoire (ex. `openssl rand -base64 48`) et posez-la dans l'environnement du serveur."
    );
  }
  return key;
}

/** Dérivation SHA-256 → 32 octets, identique à l'ancien format (`mai1.`). */
function deriveLegacyKey(material: string | Buffer): Buffer {
  const source = Buffer.isBuffer(material) ? material : Buffer.from(material);
  return createHash("sha256").update(source).digest();
}

/**
 * Dérivation HKDF-SHA256 : la même clé maîtresse produit une clé DIFFÉRENTE
 * par contexte. `info` porte le contexte (rôle), le sel est constant.
 */
function deriveKey(material: Buffer, context: string): Buffer {
  const derived = hkdfSync(
    "sha256",
    material,
    Buffer.from(HKDF_SALT, "utf8"),
    Buffer.from(context, "utf8"),
    32
  );
  return Buffer.from(derived);
}

type KeyEntry = {
  /** Matériau brut : nécessaire au HKDF du format v2. */
  material: Buffer;
  /** Clé héritée (SHA-256 nu) : nécessaire au déchiffrement des `mai1.`. */
  legacyKey: Buffer;
};

/** Clé courante (chiffrement + déchiffrement). */
function currentKey(): { id: string; entry: KeyEntry } | null {
  const material = readEnv("MCP_ENCRYPTION_KEY");
  if (!material) {
    return null;
  }
  const raw = readMasterKey(material);
  return {
    entry: { legacyKey: deriveLegacyKey(raw), material: raw },
    id: readEnv("MCP_ENCRYPTION_KEY_ID") ?? DEFAULT_KEY_ID,
  };
}

/**
 * Trousseau de déchiffrement : clé courante + clés précédentes déclarées.
 * `MCP_ENCRYPTION_PREVIOUS_KEYS` attend un JSON `{"<keyId>": "<material>"}`.
 *
 * Les clés précédentes ne sont jamais utilisées pour chiffrer, seulement pour
 * déchiffrer : une clé historique plus courte que 32 octets reste donc
 * exploitable, le temps de la migration.
 */
function keyRing(): Map<string, KeyEntry> {
  const ring = new Map<string, KeyEntry>();
  const current = currentKey();
  if (current) {
    ring.set(current.id, current.entry);
  }
  const raw = readEnv("MCP_ENCRYPTION_PREVIOUS_KEYS");
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      for (const [id, material] of Object.entries(parsed)) {
        if (typeof material === "string" && material.trim()) {
          const bytes = Buffer.from(material, "utf8");
          ring.set(id, { legacyKey: deriveLegacyKey(bytes), material: bytes });
        }
      }
    } catch {
      // Trousseau illisible : on ne casse pas le déchiffrement de la clé
      // courante, mais aucune clé précédente n'est utilisable.
    }
  }
  return ring;
}

/**
 * Clé legacy dérivée de l'URL de la base — utilisée uniquement pour migrer les
 * valeurs écrites par les versions précédentes, et seulement sur opt-in
 * explicite. Jamais pour chiffrer.
 */
function legacyDerivedKey(): Buffer | null {
  if (readEnv("MCP_ENCRYPTION_ALLOW_LEGACY_DERIVED_KEY") !== "true") {
    return null;
  }
  const source = readEnv("DATABASE_URL") ?? readEnv("POSTGRES_URL");
  return source ? deriveLegacyKey(source) : null;
}

/**
 * Une clé absente OU trop courte rend le coffre inutilisable : on répond
 * `false` pour que l'interface affiche « coffre non configuré » plutôt qu'un
 * plantage, et `encrypt` lève l'erreur typée explicite.
 */
export function isEncryptionConfigured(): boolean {
  try {
    return currentKey() !== null;
  } catch {
    return false;
  }
}

export function getEncryptionKeyId(): string | null {
  try {
    return currentKey()?.id ?? null;
  } catch {
    return null;
  }
}

export function encrypt(
  plain: string,
  context: string = DEFAULT_ENCRYPTION_CONTEXT
): string {
  if (!plain) {
    return "";
  }
  const current = currentKey();
  if (!current) {
    throw new McpEncryptionConfigError();
  }
  const iv = randomBytes(IV_LEN);
  const aad = aadFor(current.id, context);
  const cipher = createCipheriv(
    ALGO,
    deriveKey(current.entry.material, context),
    iv
  );
  // L'AAD authentifie le format, l'identifiant de clé ET le contexte : une
  // altération du préfixe ou de l'ID de clé fait échouer le tag GCM.
  cipher.setAAD(aad);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const payload = Buffer.concat([iv, tag, enc]).toString("base64");
  return `${FORMAT_PREFIX}.${current.id}.${payload}`;
}

function openWith(
  key: Buffer,
  payloadB64: string,
  aad?: Buffer
): string | null {
  try {
    const data = Buffer.from(payloadB64, "base64");
    if (data.length < IV_LEN + TAG_LEN) {
      return null;
    }
    const iv = data.subarray(0, IV_LEN);
    const tag = data.subarray(IV_LEN, IV_LEN + TAG_LEN);
    const enc = data.subarray(IV_LEN + TAG_LEN);
    const decipher = createDecipheriv(ALGO, key, iv);
    if (aad) {
      decipher.setAAD(aad);
    }
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString(
      "utf8"
    );
  } catch {
    return null;
  }
}

/**
 * Déchiffre une valeur `v2.` (contexte + AAD), une valeur `mai1.` (sans AAD,
 * clé SHA-256 historique), ou une valeur legacy base64 sur opt-in explicite.
 *
 * Le contexte DOIT être celui utilisé au chiffrement : un ciphertext de
 * `(serverA, user1)` déchiffré avec `(serverB, user1)` renvoie `""`.
 */
export function decrypt(
  stored: string,
  context: string = DEFAULT_ENCRYPTION_CONTEXT
): string {
  if (!stored) {
    return "";
  }

  if (stored.startsWith(`${FORMAT_PREFIX}.`)) {
    const [, keyId, payload] = stored.split(".", 3);
    if (!keyId || !KEY_ID_PATTERN.test(keyId) || !payload) {
      return "";
    }
    const entry = keyRing().get(keyId);
    if (!entry) {
      return "";
    }
    const key = deriveKey(entry.material, context);
    // Anciennes valeurs `v2` : l'AAD ne portait que le contexte. Le repli est
    // limité à CE format et à CETTE clé, jamais au contexte global générique.
    return (
      openWith(key, payload, aadFor(keyId, context)) ??
      openWith(key, payload, Buffer.from(context, "utf8")) ??
      ""
    );
  }

  if (stored.startsWith(`${LEGACY_VERSIONED_PREFIX}.`)) {
    const [, keyId, payload] = stored.split(".", 3);
    if (!keyId || !payload) {
      return "";
    }
    const entry = keyRing().get(keyId);
    if (!entry) {
      return "";
    }
    return openWith(entry.legacyKey, payload) ?? "";
  }

  // Format legacy : base64 nu chiffré avec la clé dérivée de l'URL de la base.
  const legacy = legacyDerivedKey();
  if (!legacy) {
    return "";
  }
  return openWith(legacy, stored) ?? "";
}

/**
 * Déchiffrement avec compatibilité de contexte pour les valeurs écrites avant
 * l'AAD contextuel (jetons d'intégration, secrets de plugin, état OAuth).
 *
 * Le repli est EXPLICITE et ciblé : `decrypt` lui-même ne tente jamais le
 * contexte global, sinon un ciphertext volé pourrait être rejoué ailleurs.
 * Les appelants doivent réécrire la valeur sous le nouveau contexte après
 * lecture (`needsReencrypt` / `reencrypt`).
 */
export type LegacyContextDecryptResult = {
  plain: string;
  usedFallbackContext: boolean;
};

export function decryptWithLegacyContextInfo(
  stored: string,
  context: string
): LegacyContextDecryptResult {
  if (!stored) {
    return { plain: "", usedFallbackContext: false };
  }
  const direct = decrypt(stored, context);
  if (direct) {
    return { plain: direct, usedFallbackContext: false };
  }
  const fallback = decrypt(stored, DEFAULT_ENCRYPTION_CONTEXT);
  if (fallback) {
    return { plain: fallback, usedFallbackContext: true };
  }
  return { plain: "", usedFallbackContext: false };
}

export function decryptWithLegacyContext(
  stored: string,
  context: string
): string {
  return decryptWithLegacyContextInfo(stored, context).plain;
}

/** Vrai si la valeur n'est pas déjà au format `v2` de la clé courante. */
export function needsReencrypt(stored: string): boolean {
  if (!stored.startsWith(`${FORMAT_PREFIX}.`)) {
    return true;
  }
  const [, keyId] = stored.split(".", 3);
  return keyId !== getEncryptionKeyId();
}

/** Indique si la valeur est au format chiffré versionné courant. */
export function isEncrypted(value: string): boolean {
  if (!value) {
    return false;
  }
  const prefix = `${FORMAT_PREFIX}.`;
  const legacyPrefix = `${LEGACY_VERSIONED_PREFIX}.`;
  const matched = value.startsWith(prefix)
    ? prefix
    : value.startsWith(legacyPrefix)
      ? legacyPrefix
      : null;
  if (!matched) {
    return false;
  }
  const [, keyId, payload] = value.split(".", 3);
  if (!keyId || !payload) {
    return false;
  }
  const data = Buffer.from(payload, "base64");
  return data.length > IV_LEN + TAG_LEN;
}

export type ReencryptResult =
  | { status: "reencrypted"; value: string }
  | { status: "already_current"; value: string }
  | { status: "undecryptable"; value: string };

/**
 * Ré-chiffre une valeur avec la clé courante et SON contexte (migration de
 * rotation ou passage `mai1` → `v2`). Une valeur indéchiffrable est signalée,
 * jamais silencieusement remplacée.
 */
export function reencrypt(
  value: string,
  context: string = DEFAULT_ENCRYPTION_CONTEXT
): ReencryptResult {
  if (!value) {
    return { status: "already_current", value };
  }
  if (!needsReencrypt(value)) {
    return { status: "already_current", value };
  }
  const plain = decrypt(value, context);
  if (!plain) {
    return { status: "undecryptable", value };
  }
  return { status: "reencrypted", value: encrypt(plain, context) };
}
