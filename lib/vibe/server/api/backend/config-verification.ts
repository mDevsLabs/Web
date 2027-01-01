// @ts-nocheck
/**
 * Codes de vérification éphémères et stub SQLite du backend Vibe.
 * Extrait de `config.ts`.
 */
const MAX_VERIFICATION_ATTEMPTS = 5;

const sqlite = {
  execute: async (..._args: any[]): Promise<{ rows: any[] }> => ({
    rows: [],
  }),
};

// ─────────────────────────────────────────────
// E-mails & Vérification (SQLite)
// ─────────────────────────────────────────────
let sqliteReady = false;

export async function initSQLite() {
  if (sqliteReady) return;
  await sqlite.execute(`
    CREATE TABLE IF NOT EXISTS verification_codes (
      email TEXT,
      code TEXT,
      action TEXT,
      expires_at DATETIME,
      attempts INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (email, action)
    );
  `);
  // Migration additive pour les bases SQLite déjà créées.
  const verificationCodeColumns = await sqlite.execute(
    "PRAGMA table_info(verification_codes)"
  );
  if (
    !verificationCodeColumns.rows.some(
      (row: any) => String(row[1]) === "attempts"
    )
  ) {
    await sqlite.execute(
      "ALTER TABLE verification_codes ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0"
    );
  }
  await sqlite.execute(`
    CREATE TABLE IF NOT EXISTS token_blacklist (
      token TEXT PRIMARY KEY,
      revoked_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await sqlite.execute(`
    CREATE TABLE IF NOT EXISTS request_rate_limits (
      bucket_key TEXT PRIMARY KEY,
      hits INTEGER NOT NULL DEFAULT 0,
      reset_at INTEGER NOT NULL
    );
  `);
  sqliteReady = true;
  console.log("[SQLite] Tables de vérification initialisées.");
}

export async function generateVerificationCode(
  email: string,
  action: string
): Promise<string> {
  // Assure que les tables SQLite existent (retry si l'init au démarrage a échoué)
  await initSQLite();

  const isDeletion = action === "delete_account";
  const length = isDeletion ? 8 : 6;
  const min = 10 ** (length - 1);
  const max = 10 ** length - 1;
  // Crypto PRNG (corrige Math.random prévisible)
  const range = max - min;
  const randomValue =
    crypto.getRandomValues(new Uint32Array(1))[0] / 0xff_ff_ff_ff;
  const code = Math.floor(min + randomValue * range)
    .toString()
    .padStart(length, "0");
  const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString(); // 10 minutes

  await sqlite.execute({
    args: [email, code, action, expiresAt],
    sql: "INSERT OR REPLACE INTO verification_codes (email, code, action, expires_at, attempts) VALUES (?, ?, ?, ?, 0)",
  });

  return code;
}

/**
 * Régénère le code d'une demande DÉJÀ existante, sans remettre le compteur
 * d'essais à zéro. Renvoie null si aucune demande vivante n'existe : un renvoi
 * ne crée jamais de code pour une adresse ou une action arbitraire.
 */
export async function regenerateVerificationCode(
  email: string,
  action: string
): Promise<{ code: string; expiresAt: string } | null> {
  await initSQLite();
  const current = await sqlite.execute({
    args: [email, action],
    sql: "SELECT code, attempts, expires_at FROM verification_codes WHERE email = ? AND action = ?",
  });
  if (current.rows.length === 0) {
    return null;
  }
  const [, attemptsRaw, expiresAtRaw] = current.rows[0] as any[];
  const attempts = Number(attemptsRaw || 0);
  const expiresAtMs = new Date(String(expiresAtRaw)).getTime();
  if (
    !Number.isFinite(expiresAtMs) ||
    expiresAtMs <= Date.now() ||
    attempts >= MAX_VERIFICATION_ATTEMPTS
  ) {
    return null;
  }
  const length = action === "delete_account" ? 8 : 6;
  const min = 10 ** (length - 1);
  const max = 10 ** length - 1;
  const randomValue =
    crypto.getRandomValues(new Uint32Array(1))[0] / 0xff_ff_ff_ff;
  const code = Math.floor(min + randomValue * (max - min))
    .toString()
    .padStart(length, "0");
  const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
  const updated = await sqlite.execute({
    args: [code, expiresAt, email, action, attempts],
    sql: "UPDATE verification_codes SET code = ?, expires_at = ? WHERE email = ? AND action = ? AND attempts = ? RETURNING email",
  });
  if (updated.rows.length === 0) {
    // Course avec une vérification concurrente : ne jamais ressusciter un code.
    return null;
  }
  return { code, expiresAt };
}

export async function verifyVerificationCode(
  email: string,
  code: string,
  action: string
): Promise<boolean> {
  await initSQLite();

  const now = new Date().toISOString();
  const normalizedCode = String(code).trim();
  // La consommation et le compteur sont atomiques pour résister aux essais concurrents.
  const accepted = await sqlite.execute({
    args: [email, normalizedCode, action, now, MAX_VERIFICATION_ATTEMPTS],
    sql: "DELETE FROM verification_codes WHERE email = ? AND code = ? AND action = ? AND expires_at >= ? AND attempts < ? RETURNING email",
  });
  if (accepted.rows.length > 0) {
    return true;
  }

  const failedAttempt = await sqlite.execute({
    args: [email, action, normalizedCode, now, MAX_VERIFICATION_ATTEMPTS],
    sql: "UPDATE verification_codes SET attempts = attempts + 1 WHERE email = ? AND action = ? AND code != ? AND expires_at >= ? AND attempts < ? RETURNING attempts",
  });
  if (
    failedAttempt.rows.length > 0 &&
    Number(failedAttempt.rows[0][0]) >= MAX_VERIFICATION_ATTEMPTS
  ) {
    await sqlite.execute({
      args: [email, action],
      sql: "DELETE FROM verification_codes WHERE email = ? AND action = ?",
    });
  } else if (failedAttempt.rows.length === 0) {
    // Nettoie un code expiré ou déjà verrouillé.
    await sqlite.execute({
      args: [email, action, now, MAX_VERIFICATION_ATTEMPTS],
      sql: "DELETE FROM verification_codes WHERE email = ? AND action = ? AND (expires_at < ? OR attempts >= ?)",
    });
  }

  return false;
}

export { sqlite };
