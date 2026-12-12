import bcrypt from "npm:bcryptjs";
import type { Hono } from "npm:hono@4";
import { internalServerErrorJson } from "./api-errors.ts";
import {
  resolveConnectionLocation,
  shouldAlertNewLogin,
} from "./auth-login-security.ts";
import { shouldRequireLoginVerification } from "./auth-login-verification-policy.ts";
import { checkPasswordPolicy } from "./auth-password-policy.ts";
import { decideResend, normalizeResendAction } from "./auth-resend-policy.ts";
import {
  BCRYPT_ROUNDS,
  clientIp,
  extractToken,
  generateVerificationCode,
  getDb,
  getTierRank,
  hashSessionToken,
  legacyIdentityMatchEnabled,
  normalizeTier,
  parseUserAgent,
  rateLimitShared,
  readTokenJti,
  regenerateVerificationCode,
  revokeAllUserSessions,
  signToken,
  sqlite,
  tokenFingerprintLabel,
  verifyToken,
  verifyVerificationCode,
} from "./config.ts";
import { sendVerificationEmail } from "./email.ts";
import { createSafeBcryptCompare } from "./lib/auth/safe-bcrypt.ts";
import { createRegisterMulti } from "./vibe-common.ts";

/**
 * Exécute une suite d'écritures dans UNE transaction lorsque le driver le
 * permet. Sans transaction, le rachat et le compteur pourraient être séparés
 * par un échec : le compte serait débloqué sans consommation, ou l'inverse.
 */
async function runInSqlTransaction<T>(
  sql: any,
  fn: (tx: any) => Promise<T>
): Promise<T> {
  if (typeof sql?.begin === "function") {
    return await sql.begin(fn);
  }
  return await fn(sql);
}

/**
 * Violation d'une contrainte UNIQUE PostgreSQL (`23505`).
 *
 * Le pré-contrôle d'unicité de `/verify-register` n'est qu'un confort : entre
 * le SELECT et l'INSERT, une inscription concurrente peut gagner. La contrainte
 * `UNIQUE (lower(email))` / `UNIQUE (lower(username))` est l'arbitre, et sa
 * violation est un refus métier — jamais un 500.
 *
 * Le code est cherché sur l'erreur, sa cause et `sourceError` : les drivers
 * Neon/Deno l'exposent à des niveaux différents.
 */
function isUniqueViolation(error: unknown): boolean {
  const candidates = [
    error,
    (error as { cause?: unknown } | null)?.cause,
    (error as { sourceError?: unknown } | null)?.sourceError,
  ];
  return candidates.some((candidate) =>
    String((candidate as { code?: unknown } | null)?.code ?? "").startsWith(
      "23505"
    )
  );
}

/** Refus métier d'un code d'abonnement, porté jusqu'à la réponse HTTP. */
class CodeAbonnementError extends Error {
  status: 400 | 403 | 404 | 409 | 410 | 429;

  constructor(status: 400 | 403 | 404 | 409 | 410 | 429, message: string) {
    super(message);
    this.status = status;
  }
}

// La comparaison sûre vit dans `lib/auth/safe-bcrypt.ts` : un module PUR, donc
// testable sans le runtime Deno de ce fichier. `bcrypt.compare` lui est injecté.
const safeBcryptCompare = createSafeBcryptCompare((password, hash) =>
  bcrypt.compare(password, hash)
);

/**
 * Lit le réglage administrateur `require_login_verification` du compte.
 *
 * Une colonne absente (environnement non migré) ou une valeur illisible exige
 * le code : la politique partagée `shouldRequireLoginVerification` ne rend
 * jamais la connexion plus faible que le défaut.
 */
async function readRequiresLoginVerification(
  sql: any,
  userId: unknown
): Promise<boolean> {
  try {
    const rows = await sql`
      SELECT require_login_verification
      FROM users
      WHERE id::text = ${String(userId)}::text
      LIMIT 1
    `;
    return shouldRequireLoginVerification(rows[0] ?? null);
  } catch (error) {
    // Colonne non migrée : comportement par défaut conservé (code exigé), mais
    // l'échec de lecture n'est plus silencieux.
    console.warn(
      "[auth] lecture de require_login_verification impossible, code exigé:",
      error instanceof Error ? error.message : String(error)
    );
    return true;
  }
}

/**
 * Enregistre une session dans `connected_devices` puis décide de l'alerte
 * « nouvelle connexion ».
 *
 * POURQUOI un helper unique : le chemin `/login` sans OTP émettait un JWT sans
 * jamais créer de ligne dans `connected_devices`. Ces sessions étaient
 * invisibles dans « Appareils connectés » et impossibles à révoquer. Le même
 * code sert donc aux chemins direct, `/verify-login` et `/verify-register`.
 *
 * L'alerte part TOUJOURS à l'adresse canonique du compte : l'ancien code
 * utilisait le champ `email` brut de la requête, qui vaut `undefined` quand la
 * connexion se fait par pseudonyme.
 */
async function registerConnectedLogin(params: {
  rawIp: string;
  sql: any;
  token: string;
  userAgent: string;
  userEmail: string;
  userId: number | string;
}): Promise<void> {
  const { os, device_model, device_version, device_name } = parseUserAgent(
    params.userAgent
  );
  const connection = await resolveConnectionLocation(params.rawIp);

  let pastDevices: Array<{
    device_name?: string | null;
    location?: string | null;
  }> = [];
  try {
    pastDevices = await params.sql`
      SELECT device_name, location FROM connected_devices
      WHERE user_id = ${String(params.userId)}::text
    `;
  } catch (err) {
    console.error("Erreur lecture appareils:", err);
  }

  const alert = shouldAlertNewLogin({
    country: connection.country,
    deviceName: device_name,
    pastDevices,
  });

  try {
    // La base ne reçoit que l'empreinte et le `jti`, jamais le JWT rejouable.
    const fingerprint = tokenFingerprintLabel(
      await hashSessionToken(params.token)
    );
    await params.sql`
      INSERT INTO connected_devices (user_id, token, token_hash, token_jti, os, device_model, device_version, ip_address, device_name, location)
      VALUES (${String(params.userId)}::text, ${fingerprint}, ${fingerprint}, ${readTokenJti(params.token)}, ${os}, ${device_model}, ${device_version}, ${connection.ip}, ${device_name}, ${connection.location})
    `;
  } catch (dbErr) {
    console.error("Erreur insertion device:", dbErr);
  }

  if (alert && params.userEmail) {
    // On n'attend pas l'envoi de l'e-mail.
    sendVerificationEmail(params.userEmail, "", "new_login", {
      device: device_name,
      location: connection.location,
    }).catch(console.error);
  }
}

export function registerAuthRoutes(app: Hono) {
  const registerMulti = createRegisterMulti(app);

  // POST /register
  registerMulti(
    "post",
    ["/register", "/v1/register", "/api/register", "/api/vibe/register"],
    async (c) => {
      try {
        // Anti-abus : 5 inscriptions / IP / 15 min, compteur partagé entre isolates.
        if (
          !(await rateLimitShared(`register:${clientIp(c)}`, 5, 15 * 60_000))
        ) {
          return c.json(
            { error: "Trop de tentatives. Réessayez plus tard." },
            429
          );
        }
        const { email, username, password } = await c.req.json();
        if (!email || !username || !password) {
          return c.json({ error: "Champs manquants." }, 400);
        }

        // Politique partagée avec le parcours Next (auth-password-policy.ts) :
        // refusée AVANT l'envoi de l'OTP, et à nouveau dans /verify-register.
        const passwordError = checkPasswordPolicy(password);
        if (passwordError) {
          return c.json({ error: passwordError }, 400);
        }

        const cleanEmail = String(email).trim().toLowerCase();
        const cleanUsername = String(username)
          .trim()
          .toLowerCase()
          .replace(/^@/, "");
        // Un pseudonyme purement numérique se confondrait avec un ID dans les
        // colonnes polymorphes (`user_id`/`userId`) : il est interdit.
        if (!/^(?=.*[a-z_])[a-z0-9_]{2,30}$/.test(cleanUsername)) {
          return c.json(
            {
              error:
                "Le nom d'utilisateur doit comporter entre 2 et 30 caractères, au moins une lettre ou un _ (lettres minuscules, chiffres, _).",
            },
            400
          );
        }

        // Limite par adresse CIBLE, en plus de l'IP : un attaquant avec un pool
        // d'adresses pouvait redemander indéfiniment un code sur la même boîte.
        if (
          !(await rateLimitShared(
            `register:email:${cleanEmail}`,
            3,
            15 * 60_000
          ))
        ) {
          return c.json(
            { error: "Trop de tentatives. Réessayez plus tard." },
            429
          );
        }

        const sql = getDb();
        const existing =
          await sql`SELECT email FROM users WHERE LOWER(email) = ${cleanEmail} OR LOWER(username) = ${cleanUsername} LIMIT 1`;

        if (existing.length > 0) {
          // Réponse NEUTRE : « déjà pris » révélait si une adresse ou un
          // pseudonyme existait. Le titulaire légitime est informé par e-mail ;
          // un tiers n'apprend rien de plus qu'un envoi réussi.
          const holderEmail = String(existing[0]?.email || "")
            .trim()
            .toLowerCase();
          if (holderEmail && holderEmail === cleanEmail) {
            sendVerificationEmail(holderEmail, "", "account_exists", {
              username: cleanUsername,
            }).catch(console.error);
          }
          return c.json({
            message:
              "Si les informations sont valides, un code de vérification a été envoyé.",
            status: "verification_required",
            success: true,
          });
        }

        const code = await generateVerificationCode(cleanEmail, "register");
        if (!code) {
          // Verrou d'essais encore vivant : ne pas réémettre de code.
          return c.json(
            { error: "Trop de tentatives. Réessayez plus tard." },
            429
          );
        }
        await sendVerificationEmail(cleanEmail, code, "register");

        return c.json({
          email: cleanEmail,
          message:
            "Si les informations sont valides, un code de vérification a été envoyé.",
          status: "verification_required",
          success: true,
        });
      } catch (err: any) {
        // Jamais `err.message` : une erreur Postgres nomme ses tables et ses
        // colonnes, et ce endpoint est anonyme.
        return internalServerErrorJson(c, "register", err);
      }
    }
  );

  // POST /verify-register
  registerMulti(
    "post",
    [
      "/verify-register",
      "/v1/verify-register",
      "/api/verify-register",
      "/api/vibe/verify-register",
    ],
    async (c) => {
      try {
        const { email, username, password, code } = await c.req.json();
        if (!email || !username || !password || !code) {
          return c.json({ error: "Champs manquants." }, 400);
        }

        // Second contrôle : le payload de cette étape est indépendant de
        // celui de /register et peut avoir été fabriqué à part.
        const passwordError = checkPasswordPolicy(password);
        if (passwordError) {
          return c.json({ error: passwordError }, 400);
        }

        const cleanEmail = String(email).trim().toLowerCase();
        const cleanUsername = String(username)
          .trim()
          .toLowerCase()
          .replace(/^@/, "");
        // Un pseudonyme purement numérique se confondrait avec un ID dans les
        // colonnes polymorphes (`user_id`/`userId`) : il est interdit.
        if (!/^(?=.*[a-z_])[a-z0-9_]{2,30}$/.test(cleanUsername)) {
          return c.json(
            {
              error:
                "Le nom d'utilisateur doit comporter entre 2 et 30 caractères, au moins une lettre ou un _ (lettres minuscules, chiffres, _).",
            },
            400
          );
        }

        // La vérification d'un code est un point d'entrée sensible : bornée par
        // IP ET par adresse cible, sur compteurs partagés entre isolates.
        const byIp = await rateLimitShared(
          `verify-register:ip:${clientIp(c)}`,
          20,
          10 * 60_000
        );
        const byEmail = await rateLimitShared(
          `verify-register:email:${cleanEmail}`,
          10,
          10 * 60_000
        );
        if (!byIp || !byEmail) {
          return c.json(
            { error: "Trop de tentatives. Réessayez plus tard." },
            429
          );
        }

        const isValid = await verifyVerificationCode(
          cleanEmail,
          code,
          "register"
        );
        if (!isValid) {
          return c.json({ error: "Code invalide ou expiré." }, 400);
        }

        const sql = getDb();
        const existing =
          await sql`SELECT id FROM users WHERE LOWER(email) = ${cleanEmail} OR LOWER(username) = ${cleanUsername} LIMIT 1`;
        if (existing.length > 0) {
          // Le code OTP prouve la maîtrise de l'adresse, pas la disponibilité
          // du pseudonyme : ne pas confirmer QUEL champ est déjà pris.
          return c.json(
            { error: "Impossible de créer le compte avec ces informations." },
            400
          );
        }

        const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);

        // Le pré-contrôle ci-dessus ne ferme pas la fenêtre TOCTOU : l'INSERT
        // est arbitré par la contrainte UNIQUE. Sa violation est un refus
        // métier neutre (on ne dit pas QUEL champ est pris).
        let result: any;
        try {
          result = await sql`
          INSERT INTO users (email, username, password_hash, tier)
          VALUES (${cleanEmail}, ${cleanUsername}, ${hash}, 'Free')
          RETURNING id, tier
        `;
        } catch (insertErr) {
          if (isUniqueViolation(insertErr)) {
            return c.json(
              {
                error: "Impossible de créer le compte avec ces informations.",
              },
              400
            );
          }
          throw insertErr;
        }

        const user = result[0];
        // `jti` identifie cette session précise, `ver` la version de session du
        // compte : la base ne reçoit que l'empreinte, jamais le JWT.
        const jti = crypto.randomUUID();
        const token = await signToken({
          sub: user.id,
          tier: user.tier,
          jti,
          ver: 0,
        });

        await registerConnectedLogin({
          rawIp: clientIp(c),
          sql,
          token,
          userAgent: c.req.header("user-agent") || "",
          userEmail: cleanEmail,
          userId: user.id,
        });

        return c.json({ success: true, tier: user.tier, token });
      } catch (err: any) {
        return internalServerErrorJson(c, "verify-register", err);
      }
    }
  );

  // POST /login
  registerMulti(
    "post",
    ["/login", "/v1/login", "/api/login", "/api/vibe/login"],
    async (c) => {
      let body: any;
      try {
        body = await c.req.json();
      } catch {
        return c.json(
          {
            error:
              "Requête JSON invalide (vérifiez les guillemets double de votre payload).",
          },
          400
        );
      }
      try {
        // Anti brute-force à DEUX dimensions, sur compteurs partagés entre
        // isolates : par IP (10 / 5 min) ET par compte (10 / 5 min). Une limite
        // uniquement par IP se contourne avec un pool d'adresses.
        const ipAllowed = await rateLimitShared(
          `login:ip:${clientIp(c)}`,
          10,
          5 * 60_000
        );
        const { email, password, identifier } = body;
        const loginId = (identifier || email || "").trim();
        if (!loginId || !password) {
          return c.json({ error: "Champs manquants." }, 400);
        }

        const cleanId = loginId.toLowerCase();
        const cleanUser = cleanId.replace(/^@/, "");
        // Clé normalisée (sans `@`) : « @pseudo » et « pseudo » doivent
        // partager le même seau, sinon le préfixe suffit à le contourner.
        const accountAllowed = await rateLimitShared(
          `login:account:${cleanUser}`,
          10,
          5 * 60_000
        );
        if (!(ipAllowed && accountAllowed)) {
          return c.json(
            { error: "Trop de tentatives. Réessayez plus tard." },
            429
          );
        }

        const sql = getDb();
        const users = await sql`
          SELECT id, email, username, password_hash, tier, is_blocked,
                 COALESCE(token_version, 0) AS token_version
          FROM users
          WHERE LOWER(email) = ${cleanId}
             OR LOWER(username) = ${cleanUser}
             OR phone = ${loginId}
          LIMIT 1
        `;
        const user = users[0];

        // Le temps de réponse ne doit pas révéler l'existence du compte :
        // quand la ligne est absente, bcrypt compare quand même, sur un hash
        // constant. Avant, `bcrypt.compare` n'était exécuté que si le compte
        // existait — une différence de temps mesurable.
        const hasLocalHash =
          typeof user?.password_hash === "string" &&
          user.password_hash.length > 0;
        const match = await safeBcryptCompare(
          String(password),
          user?.password_hash,
          { timingEqualizer: !hasLocalHash }
        );

        // Réponse UNIQUE « Identifiants invalides » pour : compte inexistant,
        // mot de passe faux, compte sans hash local et compte bloqué. Les
        // indicateurs `accountNotFound`/`invalidPassword` et le 403 distinct
        // (qui n'apparaissait qu'avec le BON mot de passe d'un compte banni)
        // permettaient d'énumérer les comptes.
        if (!(user && match) || user.is_blocked) {
          return c.json({ error: "Identifiants invalides." }, 401);
        }

        const requiresOtp = await readRequiresLoginVerification(sql, user.id);

        if (!requiresOtp) {
          // Connexion directe sans code de vérification (paramètre désactivé
          // par un administrateur). La session est enregistrée et alertée
          // comme celle issue de `/verify-login` : sinon elle serait invisible
          // dans « Appareils connectés » et impossible à révoquer.
          const token = await signToken({
            sub: user.id,
            tier: user.tier,
            jti: crypto.randomUUID(),
            ver: Number(user.token_version || 0),
          });
          await registerConnectedLogin({
            rawIp: clientIp(c),
            sql,
            token,
            userAgent: c.req.header("user-agent") || "",
            userEmail: user.email,
            userId: user.id,
          });
          return c.json({ success: true, tier: user.tier, token });
        }

        const code = await generateVerificationCode(user.email, "login");
        if (!code) {
          return c.json(
            { error: "Trop de tentatives. Réessayez plus tard." },
            429
          );
        }
        await sendVerificationEmail(user.email, code, "login");

        return c.json({
          email: user.email,
          status: "verification_required",
          success: true,
        });
      } catch (err: any) {
        return internalServerErrorJson(c, "login", err);
      }
    }
  );

  // POST /verify-login
  registerMulti(
    "post",
    [
      "/verify-login",
      "/v1/verify-login",
      "/api/verify-login",
      "/api/vibe/verify-login",
    ],
    async (c) => {
      let body: any;
      try {
        body = await c.req.json();
      } catch {
        return c.json(
          {
            error:
              "Requête JSON invalide (vérifiez les guillemets de votre payload).",
          },
          400
        );
      }

      try {
        const { email, code, identifier } = body;
        const loginId = (email || identifier || "").trim();
        if (!loginId || !code) {
          return c.json({ error: "Champs manquants." }, 400);
        }

        // La vérification d'un code est un point d'entrée sensible : elle est
        // bornée par adresse réseau et par compte, sur un compteur partagé.
        const byIp = await rateLimitShared(
          `verify-login:ip:${clientIp(c)}`,
          20,
          10 * 60_000
        );
        const byAccount = await rateLimitShared(
          `verify-login:account:${loginId.toLowerCase()}`,
          10,
          10 * 60_000
        );
        if (!byIp || !byAccount) {
          return c.json(
            { error: "Trop de tentatives. Réessayez plus tard." },
            429
          );
        }

        const cleanId = loginId.toLowerCase();
        const cleanUser = cleanId.replace(/^@/, "");

        const sql = getDb();
        const users = await sql`
          SELECT id, tier, is_blocked, email, username,
                 COALESCE(token_version, 0) AS token_version
          FROM users
          WHERE LOWER(email) = ${cleanId}
             OR LOWER(username) = ${cleanUser}
          LIMIT 1
        `;
        if (users.length === 0) {
          // Même réponse qu'un code faux : un 404 « Utilisateur introuvable »
          // distinguait un compte existant d'une adresse inconnue.
          return c.json({ error: "Code invalide ou expiré." }, 400);
        }

        const user = users[0];

        const isValid = await verifyVerificationCode(user.email, code, "login");
        if (!isValid) {
          return c.json({ error: "Code invalide ou expiré." }, 400);
        }

        // Compte bloqué par un administrateur : refus explicite (403)
        if (user.is_blocked) {
          return c.json(
            {
              blocked: true,
              error:
                "Votre compte a été bloqué par un administrateur. Contactez le support pour demander sa réactivation.",
            },
            403
          );
        }

        const jti = crypto.randomUUID();
        const token = await signToken({
          sub: user.id,
          tier: user.tier,
          jti,
          ver: Number(user.token_version || 0),
        });

        await registerConnectedLogin({
          rawIp: clientIp(c),
          sql,
          token,
          userAgent: c.req.header("user-agent") || "",
          userEmail: user.email,
          userId: user.id,
        });

        return c.json({ success: true, tier: user.tier, token });
      } catch (err: any) {
        return internalServerErrorJson(c, "verify-login", err);
      }
    }
  );

  // POST /resend-code
  registerMulti(
    "post",
    [
      "/resend-code",
      "/v1/resend-code",
      "/api/resend-code",
      "/api/vibe/resend-code",
    ],
    async (c) => {
      try {
        const { email, action } = await c.req.json();
        if (!email || !action) {
          return c.json({ error: "Champs manquants." }, 400);
        }

        // Un renvoi ne peut concerner qu'une demande de connexion ou
        // d'inscription réellement commencée. Les autres actions (suppression
        // de compte, changement d'e-mail) génèrent leur code dans leur propre
        // parcours authentifié et ne passent pas par ici.
        const normalizedAction = normalizeResendAction(action);
        if (!normalizedAction) {
          return c.json({ error: "Action non autorisée." }, 400);
        }

        const cleanEmail = String(email).trim().toLowerCase();
        if (!cleanEmail) {
          return c.json({ error: "Champs manquants." }, 400);
        }

        // Bornes partagées : par adresse réseau et par compte. Elles
        // s'appliquent AVANT toute génération, même si la demande existe.
        const byIp = await rateLimitShared(
          `resend-code:ip:${clientIp(c)}`,
          10,
          10 * 60_000
        );
        const byAccount = await rateLimitShared(
          `resend-code:account:${normalizedAction}:${cleanEmail}`,
          3,
          10 * 60_000
        );
        if (!byIp || !byAccount) {
          return c.json(
            { error: "Trop de renvois. Réessayez plus tard." },
            429
          );
        }

        const pending = await sqlite.execute({
          args: [cleanEmail, normalizedAction],
          sql: "SELECT attempts, expires_at FROM verification_codes WHERE email = ? AND action = ?",
        });
        const row = pending.rows[0];
        const decision = decideResend(
          row
            ? {
                attempts: Number(row[0] || 0),
                expiresAt: new Date(String(row[1])).getTime(),
              }
            : null,
          5
        );
        if (!decision.allowed) {
          if (decision.reason === "too_many_attempts") {
            return c.json(
              { error: "Trop de tentatives. Recommencez la demande." },
              429
            );
          }
          return c.json(
            {
              error:
                "Aucune demande de vérification en cours. Recommencez la connexion ou l'inscription.",
            },
            400
          );
        }

        // Fenêtre anti-spam d'une minute, portée par le code existant.
        const existing = await sqlite.execute({
          args: [cleanEmail, normalizedAction],
          sql: "SELECT expires_at FROM verification_codes WHERE email = ? AND action = ?",
        });
        if (existing.rows.length > 0) {
          const expiresAt = new Date(String(existing.rows[0][0]));
          const diffMinutes = (expiresAt.getTime() - Date.now()) / 60_000;
          if (diffMinutes > 9) {
            return c.json(
              {
                error: "Veuillez patienter 1 minute avant de renvoyer un code.",
              },
              429
            );
          }
        }

        const regenerated = await regenerateVerificationCode(
          cleanEmail,
          normalizedAction
        );
        if (!regenerated) {
          return c.json(
            {
              error:
                "Aucune demande de vérification en cours. Recommencez la connexion ou l'inscription.",
            },
            400
          );
        }
        await sendVerificationEmail(
          cleanEmail,
          regenerated.code,
          normalizedAction
        );

        return c.json({ success: true });
      } catch (err: any) {
        return internalServerErrorJson(c, "resend-code", err);
      }
    }
  );

  // POST /verify-code
  app.post("/verify-code", async (c) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) {
        return c.json({ error: "Non authentifié." }, 401);
      }

      const payload = await verifyToken(token);
      const userId = String(payload.sub);
      // Compteur PARTAGÉ : un seau en mémoire par isolate se contournait en
      // répartissant les tentatives sur plusieurs instances.
      if (!(await rateLimitShared(`verify-code:${userId}`, 10, 15 * 60_000))) {
        return c.json(
          { error: "Trop de tentatives. Réessayez plus tard." },
          429
        );
      }

      const body = await c.req.json();
      const rawCode = body?.code;
      if (!rawCode) {
        return c.json({ error: "Code requis." }, 400);
      }

      const inputCode = String(rawCode).trim().toUpperCase();
      const sql = getDb();

      // Identité canonique et forfait ACTUEL : toutes les écritures qui
      // suivent portent sur `users.id`, jamais sur une variante héritée.
      const userRows = await sql`
        SELECT id::text AS id, tier, email, username
        FROM users
        WHERE id::text = ${userId}::text
        LIMIT 1
      `;
      if (userRows.length === 0) {
        return c.json({ error: "Compte utilisateur introuvable." }, 404);
      }
      const canonicalUserId = String(userRows[0].id);
      const currentTier = normalizeTier(userRows[0].tier);

      let newTier: string | null = null;
      let dbCodeId: number | null = null;
      // Libellé du code d'environnement réellement utilisé (journalisation).
      let envCodeLabel: string | null = null;

      // 1. Recherche dans la table subscription_codes de la base de données
      try {
        const codeRows = await sql`
          SELECT id, code, tier, max_uses, uses_count, is_active, expires_at
          FROM subscription_codes
          WHERE UPPER(code) = UPPER(${inputCode})
          LIMIT 1
        `;

        if (codeRows.length > 0) {
          const row = codeRows[0];

          if (!row.is_active) {
            return c.json(
              { error: "Ce code d'abonnement est désactivé." },
              400
            );
          }

          if (row.expires_at && new Date(row.expires_at) < new Date()) {
            return c.json({ error: "Ce code d'abonnement a expiré." }, 400);
          }

          if (
            row.max_uses > 0 &&
            Number(row.uses_count) >= Number(row.max_uses)
          ) {
            return c.json(
              { error: "Ce code a atteint son quota maximal d'utilisations." },
              400
            );
          }

          // Aucun pré-contrôle « déjà utilisé » ici : il était exécuté AVANT
          // la réservation atomique, donc deux requêtes concurrentes du même
          // compte passaient toutes les deux. Le doublon est désormais détecté
          // par la contrainte UNIQUE(code_id, user_id) et le `RETURNING` de
          // l'INSERT, plus bas.
          newTier = row.tier;
          dbCodeId = row.id;
        }
      } catch (dbErr) {
        console.warn(
          "Table subscription_codes non accessible, vérification fallback ENV:",
          dbErr
        );
      }

      // 2. Fallback vers les variables d'environnement si non trouvé en base
      if (!newTier) {
        const upgradeCodes: Record<string, string> = {};

        const plusCode =
          Deno.env.get("MAI_PLUS_CODE") || Deno.env.get("PLUS_CODE");
        if (plusCode) {
          upgradeCodes[plusCode.trim().toUpperCase()] = "Plus";
        }

        const proCode =
          Deno.env.get("MAI_PRO_CODE") || Deno.env.get("PRO_CODE");
        if (proCode) {
          upgradeCodes[proCode.trim().toUpperCase()] = "Pro";
        }

        const maxCode =
          Deno.env.get("MAI_MAX_CODE") || Deno.env.get("MAX_CODE");
        if (maxCode) {
          upgradeCodes[maxCode.trim().toUpperCase()] = "Max";
        }

        newTier = upgradeCodes[inputCode] || null;
        if (newTier) {
          envCodeLabel = inputCode;
        }
      }

      if (!newTier) {
        console.log(`[Verify-Code] Code invalide soumis par user=${userId}`);
        return c.json({ error: "Code invalide ou expiré." }, 400);
      }

      // Ordre STRICT des forfaits : Free < Plus < Pro < Max. Un code ne fait
      // que monter. Sans cette garde, un compte Max saisissant un code Plus
      // était rétrogradé — et perdait ses avantages par une simple saisie.
      const targetTier = normalizeTier(newTier);
      if (getTierRank(targetTier) < getTierRank(currentTier)) {
        return c.json(
          {
            error: `Ce code débloque le forfait ${targetTier}, inférieur à votre forfait actuel (${currentTier}).`,
          },
          409
        );
      }

      // Réservation atomique, DANS CET ORDRE :
      //   1. insérer le rachat (UNIQUE(code_id, user_id)) et vérifier le
      //      `RETURNING` — c'est lui qui départage deux requêtes concurrentes ;
      //   2. seulement ensuite incrémenter `uses_count`.
      // L'ordre inverse (compteur puis journal) laissait un compte consommer
      // deux usages du même code avec deux requêtes simultanées.
      try {
        await runInSqlTransaction(sql, async (tx) => {
          if (dbCodeId === null) {
            // Code d'environnement (tolérance transitoire) : il est JOURNALISÉ
            // comme les autres et borné à un rachat par compte, au lieu d'être
            // utilisable à l'infini sans trace.
            const rachatEnv = await tx`
              INSERT INTO subscription_code_redemptions (code_id, user_id, code_label)
              VALUES (NULL, ${canonicalUserId}::text, ${envCodeLabel}::text)
              ON CONFLICT DO NOTHING
              RETURNING id
            `;
            if (rachatEnv.length === 0) {
              throw new CodeAbonnementError(
                400,
                "Vous avez déjà débloqué votre forfait avec ce code."
              );
            }
          } else {
            const rachat = await tx`
              INSERT INTO subscription_code_redemptions (code_id, user_id)
              VALUES (${dbCodeId}, ${canonicalUserId}::text)
              ON CONFLICT DO NOTHING
              RETURNING id
            `;
            if (rachat.length === 0) {
              throw new CodeAbonnementError(
                400,
                "Vous avez déjà débloqué votre forfait avec ce code."
              );
            }

            const claim = await tx`
              UPDATE subscription_codes
              SET uses_count = COALESCE(uses_count, 0) + 1,
                  is_active = CASE
                    WHEN COALESCE(max_uses, 0) > 0
                      AND COALESCE(uses_count, 0) + 1 >= max_uses
                    THEN FALSE
                    ELSE is_active
                  END
              WHERE id = ${dbCodeId}
                AND is_active = TRUE
                AND (
                  COALESCE(max_uses, 0) <= 0
                  OR COALESCE(uses_count, 0) < max_uses
                )
                AND (expires_at IS NULL OR expires_at > NOW())
              RETURNING id
            `;
            if (claim.length === 0) {
              throw new CodeAbonnementError(
                400,
                "Ce code a atteint son quota maximal d'utilisations."
              );
            }
          }

          // 3. Mise à jour du compte et de ses clés API, sur l'ID CANONIQUE.
          await tx`
            UPDATE users SET tier = ${targetTier}
            WHERE id::text = ${canonicalUserId}::text
          `;
          await tx`
            UPDATE mprojects_api_keys SET plan = ${targetTier}
            WHERE user_id::text = ${canonicalUserId}::text
          `;
          // Tant que la migration des propriétaires n'est pas terminée, les
          // clés créées avant elle peuvent porter un e-mail ou un pseudonyme.
          if (legacyIdentityMatchEnabled()) {
            const legacyEmail = String(userRows[0].email || "")
              .trim()
              .toLowerCase();
            const legacyUsername = String(userRows[0].username || "")
              .trim()
              .toLowerCase();
            await tx`
              UPDATE mprojects_api_keys SET plan = ${targetTier}
              WHERE (${legacyEmail} <> '' AND LOWER(user_id::text) = ${legacyEmail})
                 OR (${legacyUsername} <> '' AND LOWER(user_id::text) = ${legacyUsername})
            `;
          }
        });
      } catch (claimErr) {
        if (claimErr instanceof CodeAbonnementError) {
          return c.json({ error: claimErr.message }, claimErr.status);
        }
        throw claimErr;
      }

      // 5. Envoi d'un e-mail de remerciements pour la souscription
      try {
        const mailUserRows =
          await sql`SELECT email, username FROM users WHERE id::text = ${canonicalUserId}::text LIMIT 1`;
        if (mailUserRows.length > 0 && mailUserRows[0].email) {
          await sendVerificationEmail(
            mailUserRows[0].email,
            "",
            "subscription_unlocked",
            {
              tier: targetTier,
              username: mailUserRows[0].username,
            }
          );
        }
      } catch (mailErr) {
        console.error(
          "Erreur envoi email remerciements souscription:",
          mailErr
        );
      }

      // 6. Nouveau token JWT avec le tier débloqué.
      //
      // L'ancien jeton portait `tier` dans son payload : il doit être révoqué
      // (version de session incrémentée), sinon une rétrogradation ultérieure
      // resterait sans effet jusqu'à son expiration.
      const nextVersion = await revokeAllUserSessions(canonicalUserId);
      const newToken = await signToken({
        sub: canonicalUserId,
        tier: targetTier,
        jti: crypto.randomUUID(),
        ver: nextVersion ?? 0,
      });

      return c.json({
        message: `Merci d'avoir souscrit au forfait ${targetTier} !`,
        success: true,
        tier: targetTier,
        token: newToken,
      });
    } catch (err: any) {
      return internalServerErrorJson(c, "verify-code", err);
    }
  });

  // POST /update-profile
  app.post("/update-profile", async (c) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) {
        return c.json({ error: "Non authentifié." }, 401);
      }

      const payload = await verifyToken(token);
      const userId = payload.sub as string;

      const body = await c.req.json();
      const {
        username,
        email,
        phone,
        password,
        currentPassword,
        newsletter,
        notify_limits,
        auto_logout_minutes,
      } = body;
      const sql = getDb();

      // Vérification obligatoire du mot de passe actuel
      if (!currentPassword) {
        return c.json(
          {
            error:
              "Le mot de passe actuel est obligatoire pour modifier vos informations.",
          },
          400
        );
      }

      // La comparaison du mot de passe actuel est un point de brute-force :
      // un JWT volé ne doit pas permettre d'essayer des milliers de valeurs.
      // Borne stricte, par compte, sur compteur partagé.
      if (
        !(await rateLimitShared(`update-profile:pwd:${userId}`, 5, 15 * 60_000))
      ) {
        return c.json(
          { error: "Trop de tentatives. Réessayez plus tard." },
          429
        );
      }

      const currentUser =
        await sql`SELECT email, password_hash FROM users WHERE id::text = ${userId}::text LIMIT 1`;
      if (!currentUser || currentUser.length === 0) {
        return c.json({ error: "Utilisateur introuvable." }, 404);
      }

      const passMatch = await safeBcryptCompare(
        String(currentPassword),
        currentUser[0].password_hash
      );
      if (!passMatch) {
        return c.json({ error: "Le mot de passe actuel est incorrect." }, 400);
      }

      // ── Toutes les validations passent AVANT la première écriture ──
      //
      // Le handler écrivait le username, PUIS testait l'e-mail : un conflit
      // d'adresse renvoyait 400 avec le nom d'utilisateur déjà modifié. Rien
      // n'est écrit ici avant que chaque champ soit validé.
      let cleanUsername: string | null = null;
      if (username?.trim()) {
        const normalizedUsername = username
          .trim()
          .toLowerCase()
          .replace(/^@/, "");
        if (!/^(?=.*[a-z_])[a-z0-9_]{2,30}$/.test(normalizedUsername)) {
          return c.json(
            {
              error:
                "Le nom d'utilisateur doit comporter entre 2 et 30 caractères (lettres minuscules, chiffres, _).",
            },
            400
          );
        }
        cleanUsername = normalizedUsername;
        const existing =
          await sql`SELECT id FROM users WHERE LOWER(username) = ${cleanUsername} AND id::text != ${userId}::text LIMIT 1`;
        if (existing.length > 0) {
          return c.json(
            {
              error: "Ce nom d'utilisateur est déjà pris par un autre compte.",
            },
            400
          );
        }
      }

      // E-mail normalisé en minuscules et comparé en minuscules : le login fait
      // `LOWER(email)`, un test sensible à la casse laissait créer deux comptes
      // pour la même adresse.
      const currentEmail = (currentUser[0].email || "").trim().toLowerCase();
      let pendingEmail: string | null = null;
      if (email?.trim()) {
        const cleanEmail = email.trim().toLowerCase();
        if (
          cleanEmail.length > 320 ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)
        ) {
          return c.json({ error: "Adresse e-mail invalide." }, 400);
        }
        const existing =
          await sql`SELECT id FROM users WHERE LOWER(email) = ${cleanEmail} AND id::text != ${userId}::text LIMIT 1`;
        if (existing.length > 0) {
          return c.json(
            { error: "Cette adresse e-mail est déjà utilisée." },
            400
          );
        }
        if (cleanEmail !== currentEmail) {
          pendingEmail = cleanEmail;
        }
      }

      // `phone` sert d'identifiant de connexion : normalisé puis validé, sinon
      // deux écritures du même numéro créent deux identités.
      const phoneProvided = phone !== undefined;
      let cleanPhone: string | null = null;
      if (phoneProvided) {
        cleanPhone = phone
          ? String(phone)
              .replace(/[\s().-]/g, "")
              .trim()
          : null;
        if (cleanPhone && !/^\+?\d{6,15}$/.test(cleanPhone)) {
          return c.json({ error: "Numéro de téléphone invalide." }, 400);
        }
        if (cleanPhone) {
          const existing =
            await sql`SELECT id FROM users WHERE phone = ${cleanPhone} AND id::text != ${userId}::text LIMIT 1`;
          if (existing.length > 0) {
            return c.json(
              {
                error:
                  "Ce numéro de téléphone est déjà associé à un autre compte.",
              },
              400
            );
          }
        }
      }

      // Bornes strictes : n'importe quel entier était accepté (négatif, nul,
      // démesuré) et pilotait la durée de session.
      let autoLogoutMinutes: number | null = null;
      if (auto_logout_minutes !== undefined) {
        const parsed = Number(auto_logout_minutes);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10_080) {
          return c.json(
            {
              error:
                "Durée de déconnexion automatique invalide (1 à 10 080 minutes).",
            },
            400
          );
        }
        autoLogoutMinutes = parsed;
      }

      let newHash: string | null = null;
      if (password?.trim()) {
        // Même politique que la création de compte : le minimum de 6
        // caractères historique est conservé, la borne maximale s'ajoute.
        const passwordError = checkPasswordPolicy(password);
        if (passwordError) {
          return c.json({ error: passwordError }, 400);
        }
        newHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
      }

      // ── Écriture unique : atomique ──
      //
      // Quand un changement d'e-mail est demandé, les autres champs sont
      // appliqués MAINTENANT (l'appelant reçoit `email_verification_required`
      // et l'adresse n'est écrite qu'après saisie du code). Le comportement est
      // explicite : une mutation mixte n'est jamais silencieusement ignorée.
      await sql`
        UPDATE users SET
          username = COALESCE(${cleanUsername}::text, username),
          phone = CASE WHEN ${phoneProvided}::boolean THEN ${cleanPhone}::varchar ELSE phone END,
          newsletter = COALESCE(${newsletter === undefined ? null : Boolean(newsletter)}::boolean, newsletter),
          notify_limits = COALESCE(${notify_limits === undefined ? null : Boolean(notify_limits)}::boolean, notify_limits),
          password_hash = COALESCE(${newHash}::text, password_hash)
        WHERE id::text = ${userId}::text
      `;

      if (autoLogoutMinutes !== null) {
        await sql`
          UPDATE users SET auto_logout_minutes = ${autoLogoutMinutes} WHERE id::text = ${userId}::text
        `.catch((err: unknown) => {
          console.warn(
            "[auth] auto_logout_minutes non enregistré:",
            err instanceof Error ? err.message : err
          );
        });
      }

      // Changement de mot de passe : toutes les sessions sont révoquées
      // (`token_version` + liste noire par appareil), et la session courante
      // reçoit un jeton neuf — sinon la modification déconnecte son auteur.
      let refreshedToken: string | undefined;
      if (newHash) {
        const nextVersion = await revokeAllUserSessions(userId);
        const refreshed = await sql`
          SELECT email, username, phone, avatar_url, tier
          FROM users WHERE id::text = ${userId}::text LIMIT 1
        `;
        const row = refreshed[0];
        if (row) {
          try {
            refreshedToken = await signToken({
              avatarUrl: row.avatar_url || null,
              email: row.email,
              id: userId,
              phone: row.phone || "",
              sub: userId,
              tier: row.tier || "Free",
              username: row.username,
              ver: nextVersion ?? 0,
            });
          } catch (error: unknown) {
            // Le mot de passe est déjà changé et toutes les sessions révoquées :
            // le jeton de continuité est un confort, mais son échec se trace.
            console.warn("[auth] jeton de continuité non émis:", {
              message: error instanceof Error ? error.message : String(error),
            });
          }
        }
      }

      if (pendingEmail) {
        try {
          const code = await generateVerificationCode(
            pendingEmail,
            "verify_new_email"
          );
          if (!code) {
            return c.json(
              { error: "Trop de tentatives. Réessayez plus tard." },
              429
            );
          }
          await sendVerificationEmail(pendingEmail, code, "verify_new_email");
        } catch (mailErr) {
          console.warn(
            "[auth] envoi du code de changement d'e-mail impossible:",
            mailErr instanceof Error ? mailErr.message : mailErr
          );
          return c.json(
            {
              error:
                "Profil enregistré, mais le code de vérification de la nouvelle adresse n'a pas pu être envoyé. Réessayez.",
              success: false,
              ...(refreshedToken ? { token: refreshedToken } : {}),
            },
            502
          );
        }
        return c.json({
          email: pendingEmail,
          status: "email_verification_required",
          success: true,
          ...(refreshedToken ? { token: refreshedToken } : {}),
        });
      }

      const updatedUser =
        await sql`SELECT username, email, phone, tier, newsletter, notify_limits FROM users WHERE id::text = ${userId}::text LIMIT 1`;
      const user = updatedUser[0];

      return c.json({
        email: user?.email,
        newsletter: user?.newsletter,
        notify_limits: user?.notify_limits,
        phone: user?.phone,
        success: true,
        tier: user?.tier,
        username: user?.username,
        ...(refreshedToken ? { token: refreshedToken } : {}),
      });
    } catch (error: any) {
      // Jamais le détail dans la réponse, mais toujours dans les journaux : un
      // échec muet de mise à jour de profil est indiagnosticable.
      console.error("[auth] mise à jour du profil impossible:", {
        message: error instanceof Error ? error.message : String(error),
      });
      return c.json({ error: "Erreur lors de la mise à jour du profil." }, 500);
    }
  });

  // POST /verify-new-email
  app.post("/verify-new-email", async (c) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) {
        return c.json({ error: "Non authentifié." }, 401);
      }
      const payload = await verifyToken(token);
      const userId = payload.sub as string;

      const { email, code } = await c.req.json();
      if (!email || !code) {
        return c.json({ error: "Champs manquants." }, 400);
      }

      const cleanEmail = String(email).trim().toLowerCase();
      if (
        cleanEmail.length > 320 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)
      ) {
        return c.json({ error: "Adresse e-mail invalide." }, 400);
      }

      const isValid = await verifyVerificationCode(
        cleanEmail,
        code,
        "verify_new_email"
      );
      if (!isValid) {
        return c.json({ error: "Code invalide ou expiré." }, 400);
      }

      const sql = getDb();
      // Unicité et écriture dans la MÊME instruction. Le handler écrivait
      // `UPDATE users SET email = ...` sans recontrôler l'unicité : deux
      // comptes pouvaient finir avec la même adresse (le login en choisissait
      // un au hasard).
      const updated = await sql`
        UPDATE users SET email = ${cleanEmail}
        WHERE id::text = ${userId}::text
          AND NOT EXISTS (
            SELECT 1 FROM users other
            WHERE LOWER(other.email) = ${cleanEmail}
              AND other.id::text <> ${userId}::text
          )
        RETURNING id
      `;
      if (updated.length === 0) {
        return c.json(
          {
            error:
              "Cette adresse e-mail est déjà utilisée par un autre compte.",
          },
          409
        );
      }

      return c.json({ email: cleanEmail, success: true });
    } catch (err: any) {
      return internalServerErrorJson(c, "verify-new-email", err);
    }
  });

  // POST /request-delete-account
  app.post("/request-delete-account", async (c) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) {
        return c.json({ error: "Non authentifié." }, 401);
      }
      const payload = await verifyToken(token);
      const userId = payload.sub as string;

      const sql = getDb();
      const currentUser =
        await sql`SELECT email FROM users WHERE id::text = ${userId}::text LIMIT 1`;
      if (!currentUser || currentUser.length === 0) {
        return c.json({ error: "Utilisateur introuvable." }, 404);
      }

      const email = currentUser[0].email;
      const code = await generateVerificationCode(email, "delete_account");
      if (!code) {
        return c.json(
          { error: "Trop de tentatives. Réessayez plus tard." },
          429
        );
      }
      await sendVerificationEmail(email, code, "delete_account");

      return c.json({ email, success: true });
    } catch (err: any) {
      return internalServerErrorJson(c, "request-delete-account", err);
    }
  });

  // POST /confirm-delete-account
  app.post("/confirm-delete-account", async (c) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) {
        return c.json({ error: "Non authentifié." }, 401);
      }
      const payload = await verifyToken(token);
      const userId = payload.sub as string;

      const { password, code, confirmationText } = await c.req.json();
      if (!password || !code || confirmationText !== "SUPPRIMER LE COMPTE") {
        return c.json(
          { error: "Informations de confirmation invalides." },
          400
        );
      }

      const sql = getDb();
      const currentUser =
        await sql`SELECT email, password_hash FROM users WHERE id::text = ${userId}::text LIMIT 1`;
      if (!currentUser || currentUser.length === 0) {
        return c.json({ error: "Utilisateur introuvable." }, 404);
      }

      const passMatch = await safeBcryptCompare(
        String(password),
        currentUser[0].password_hash
      );
      if (!passMatch) {
        return c.json({ error: "Mot de passe incorrect." }, 400);
      }

      const email = currentUser[0].email;
      const isValid = await verifyVerificationCode(
        email,
        code,
        "delete_account"
      );
      if (!isValid) {
        return c.json({ error: "Code invalide ou expiré." }, 400);
      }

      // ── Effacement complet (RGPD) ──
      //
      // Le handler ne révoquait que le jeton COURANT : les autres appareils
      // restaient connectés 7 jours sur un `sub` supprimé, les clés API
      // continuaient d'authentifier personne mais restaient lisibles, et les
      // fichiers cloud (lignes + objets S3) survivaient au compte.
      //
      // 1. Toutes les sessions : `token_version` incrémenté et appareils en
      //    liste noire, AVANT la suppression de la ligne `users` (qui porte la
      //    version).
      await revokeAllUserSessions(userId);

      // 2. Clés API du compte. Fail-closed : des clés survivantes garderaient
      // un accès au compte supprimé, donc l'échec interrompt la suppression.
      await sql`DELETE FROM mprojects_api_keys WHERE user_id = ${userId}::text`;

      // 3. Fichiers cloud : objets S3 puis lignes `cloud_files` / quota.
      try {
        const { purgeUserCloudStorage } = await import("./storage.ts");
        await purgeUserCloudStorage(userId);
      } catch (err) {
        console.error(
          "[auth] purge du stockage cloud impossible:",
          err instanceof Error ? err.message : err
        );
      }

      // 4. Codes de vérification résiduels, puis le compte.
      if (email) {
        // Auxiliaire : un code résiduel expire de toute façon. Tracé, jamais
        // avalé en silence.
        await sql`DELETE FROM verification_codes WHERE email = ${email}`.catch(
          (error: unknown) => {
            console.warn("[auth] purge des codes de vérification ignorée:", {
              message: error instanceof Error ? error.message : String(error),
            });
          }
        );
      }
      await sql`DELETE FROM users WHERE id::text = ${userId}::text`;

      // 5. Le jeton courant, enfin, pour la réponse en cours.
      await sqlite.execute({
        args: [token],
        sql: "INSERT OR IGNORE INTO token_blacklist (token) VALUES (?)",
      });

      return c.json({ success: true });
    } catch (err: any) {
      return internalServerErrorJson(c, "confirm-delete-account", err);
    }
  });

  // GET /api-keys
  //
  // La gestion des clés est réservée à une SESSION utilisateur (JWT vérifié).
  // Une clé API n'ouvre jamais cette route : sinon la fuite d'une seule clé
  // (CLI, dépôt, journal) permettait de lister — donc de récolter — toutes les
  // clés du compte.
  //
  // La réponse ne contient plus aucun secret : uniquement la référence
  // publique (`key_prefix`) et les quatre derniers caractères. Le secret
  // complet n'existe qu'une fois, dans la réponse de création.
  app.get("/api-keys", async (c) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) {
        return c.json({ error: "Non authentifié." }, 401);
      }

      let payload: { sub?: unknown };
      try {
        payload = await verifyToken(token);
      } catch {
        // Une clé API (ou tout autre jeton opaque) n'est pas un JWT de session.
        const looksLikeApiKey = /^(mai-|mai_live|mp-|sk_mp_)/.test(token);
        return looksLikeApiKey
          ? c.json(
              {
                error:
                  "La gestion des clés API exige une session utilisateur, pas une clé API.",
              },
              403
            )
          : c.json({ error: "Non authentifié." }, 401);
      }

      const userId = typeof payload.sub === "string" ? payload.sub.trim() : "";
      if (!userId) {
        return c.json({ error: "Non authentifié." }, 401);
      }

      const sql = getDb();

      // Identité canonique unique : jamais l'e-mail ni le pseudonyme.
      const [uRows, keyRows] = await Promise.all([
        sql`SELECT tier FROM users WHERE id::text = ${userId}::text LIMIT 1`,
        sql`
          SELECT
            k.key_prefix,
            k.key_last4,
            k.key_name,
            k.plan,
            k.request_count,
            k.created_at,
            k.last_used_at,
            u.tier as user_tier,
            -- Lignes historiques : partie publique dérivée SANS projeter le
            -- secret, qui n'est jamais renvoyé au client.
            CASE
              WHEN k.key_prefix IS NULL
              THEN substring(k.api_key from '^(mai-(?:free|plus|pro|max)-[A-Za-z0-9]{5})')
            END AS legacy_prefix,
            CASE
              WHEN k.key_last4 IS NULL AND k.api_key !~ '^[a-f0-9]{64}$'
              THEN right(k.api_key, 4)
            END AS legacy_last4
          FROM mprojects_api_keys k
          LEFT JOIN users u ON k.user_id = u.id::text
          WHERE k.user_id = ${userId}::text
          ORDER BY k.created_at DESC
        `.catch(() => []),
      ]);

      const userTier = uRows[0]?.tier || "Free";
      const validTiers = ["free", "plus", "pro", "max"];

      const keys = keyRows.map((k: any) => {
        const rawPlan = String(k.plan || "").trim();
        const planLower = rawPlan.toLowerCase();
        const isPlanTier = validTiers.includes(planLower);

        // Nom personnalisé de la clé
        const keyName =
          k.key_name ||
          (isPlanTier ? `Clé ${rawPlan}` : rawPlan) ||
          "Clé API Principale";
        // Le forfait est strictement le forfait d'abonnement du compte (free, plus, pro, max)
        const effectivePlan =
          k.user_tier || userTier || (isPlanTier ? rawPlan : "Plus");

        const keyPrefix = String(k.key_prefix ?? k.legacy_prefix ?? "").trim();
        const last4 = String(k.key_last4 ?? k.legacy_last4 ?? "").trim();
        const masked = keyPrefix
          ? `${keyPrefix}…${last4 || "••••"}`
          : "••••••••";

        return {
          created_at: k.created_at,
          key_hint: masked,
          key_last4: last4 || null,
          key_prefix: keyPrefix || null,
          last_used_at: k.last_used_at,
          name: keyName,
          plan: effectivePlan,
          request_count: Number(k.request_count || 0),
        };
      });

      return c.json({ keys, success: true });
    } catch (err: any) {
      // Jamais `err.message` : une erreur SQL peut contenir l'URL de connexion.
      return internalServerErrorJson(c, "api-keys", err);
    }
  });
}
