// Issue #9 — la politique de mot de passe doit être appliquée par le handler
// Hono d'inscription (et ses alias), pas seulement par le parcours Next.
//
// Les fichiers racine tournent sur Val Town (imports `npm:`) : le test charge
// `auth.ts` par transpilation + bac à sable (même technique que
// `backend-root-audit.test.ts`) et appelle RÉELLEMENT les handlers enregistrés
// sur chaque alias, avec des stubs pour la base, l'e-mail et les jetons.
import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { describe, expect, it, vi } from "vitest";
import {
  checkPasswordPolicy,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from "@/auth-password-policy";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

type Handler = (
  c: unknown
) => Promise<{ body: Record<string, unknown>; status: number }>;

type RegisterMulti = (
  method: string,
  paths: string[],
  handler: Handler
) => void;

function transpile(file: string): string {
  const text = readFileSync(path.join(ROOT, file), "utf8");
  const { code, warnings } = transformSync(text, {
    format: "cjs",
    loader: "ts",
    sourcefile: file,
    target: "es2022",
  });
  expect(warnings).toEqual([]);
  return code;
}

function loadModule(
  file: string,
  stubs: Record<string, unknown>
): Record<string, unknown> {
  const mod: { exports: Record<string, unknown> } = { exports: {} };
  runInNewContext(transpile(file), {
    console: { error: vi.fn(), warn: vi.fn() },
    crypto: globalThis.crypto,
    Date,
    exports: mod.exports,
    module: mod,
    TextDecoder,
    TextEncoder,
    require: (name: string) => {
      if (name === "./auth-password-policy.ts") {
        const policyMod: { exports: Record<string, unknown> } = { exports: {} };
        runInNewContext(transpile("auth-password-policy.ts"), {
          crypto: globalThis.crypto,
          exports: policyMod.exports,
          module: policyMod,
          require: () => {
            throw new Error("Aucune dépendance attendue.");
          },
          TextDecoder,
          TextEncoder,
        });
        return policyMod.exports;
      }
      if (!Object.hasOwn(stubs, name)) {
        throw new Error(`Dépendance non stubée : ${name}`);
      }
      return stubs[name];
    },
  });
  return mod.exports;
}

function makeContext(payload: unknown) {
  return {
    json: (body: Record<string, unknown>, status = 200) => ({ body, status }),
    req: {
      header: () => "",
      json: async () => payload,
    },
  };
}

type BuildOptions = {
  /** Clés de rate-limit (préfixes) réputées saturées. */
  blockedKeys?: string[];
  /** Code émis par `generateVerificationCode` (`null` = verrou d'essais). */
  generatedCode?: string | null;
  /** Erreur levée par l'INSERT utilisateur (ex. violation UNIQUE). */
  insertError?: unknown;
  /** Lignes renvoyées par la recherche de connexion. */
  loginRows?: unknown[];
  /** Résultat de `bcrypt.compare` (vrai par défaut, comme avant). */
  passwordMatches?: boolean;
};

const DEFAULT_LOGIN_ROWS = [
  {
    email: "testeur@x.fr",
    id: "u1",
    is_blocked: false,
    password_hash: "h",
    tier: "Free",
    token_version: 0,
    username: "testeur",
  },
];

function makeSql(options: BuildOptions = {}) {
  return async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join("?");
    void values;
    if (text.includes("SELECT id, email, username, password_hash")) {
      return options.loginRows ?? DEFAULT_LOGIN_ROWS;
    }
    if (text.includes("require_login_verification")) {
      return [{ flag: false }];
    }
    if (text.includes("SELECT email, password_hash FROM users")) {
      return [{ email: "testeur@x.fr", password_hash: "h" }];
    }
    if (text.includes("INSERT INTO users")) {
      if (options.insertError) {
        throw options.insertError;
      }
      return [{ id: "u1", tier: "Free" }];
    }
    return [];
  };
}

function buildHandlers(options: BuildOptions = {}) {
  const sql = makeSql(options);
  const limiterKeys: string[] = [];
  const routes = new Map<string, Handler>();
  const sendVerificationEmail = vi.fn(async () => true);
  const registerMulti: RegisterMulti = (_method, paths, handler) => {
    for (const p of paths) routes.set(p, handler);
  };
  const app: Record<string, unknown> = {};
  for (const method of ["get", "post", "put", "delete", "patch"]) {
    app[method] = (p: string, handler: Handler) => routes.set(p, handler);
  }

  const mod = loadModule("auth.ts", {
    "./api-errors.ts": {
      internalServerErrorJson: (
        _c: unknown,
        _context: string,
        _error: unknown,
        status = 500
      ) => ({ body: {}, status }),
    },
    "./lib/auth/safe-bcrypt.ts": {
      createSafeBcryptCompare:
        (compare: (password: string, hash: string) => Promise<boolean>) =>
        async (
          password: string,
          hash: string | null | undefined,
          opts: { timingEqualizer?: boolean } = {}
        ) => {
          if (!hash) {
            if (opts.timingEqualizer) {
              await compare(password, "hash-constant").catch(() => false);
            }
            return false;
          }
          try {
            return await compare(password, hash);
          } catch {
            return false;
          }
        },
    },
    "./auth-login-security.ts": {
      resolveConnectionLocation: async () => ({
        country: null,
        ip: "Local",
        location: "Local",
      }),
      shouldAlertNewLogin: () => false,
    },
    "./auth-login-verification-policy.ts": {
      shouldRequireLoginVerification: () => true,
    },
    "./auth-resend-policy.ts": {
      decideResend: () => ({ ok: true }),
      normalizeResendAction: (action: string) => action,
    },
    "./config.ts": {
      BCRYPT_ROUNDS: 4,
      clientIp: () => "127.0.0.1",
      extractToken: () => "jeton-de-test",
      generateVerificationCode: async () =>
        options.generatedCode === undefined ? "123456" : options.generatedCode,
      getDb: () => sql,
      parseUserAgent: () => ({
        device_model: "",
        device_name: "",
        device_version: "",
        os: "",
      }),
      rateLimit: async () => true,
      rateLimitShared: async (key: string) => {
        limiterKeys.push(key);
        return !(options.blockedKeys ?? []).some((prefix) =>
          key.startsWith(prefix)
        );
      },
      regenerateVerificationCode: async () => "123456",
      revokeAllUserSessions: async () => 1,
      signToken: async () => "jeton-signe",
      sqlite: {},
      verifyToken: async () => ({ sub: "u1", tier: "Free" }),
      verifyVerificationCode: async () => true,
    },
    "./email.ts": { sendVerificationEmail },
    "./vibe-common.ts": { createRegisterMulti: () => registerMulti },
    "npm:bcryptjs": {
      compare: async () => options.passwordMatches ?? true,
      hash: async () => "hash",
    },
  });

  const registerAuthRoutes = mod.registerAuthRoutes;
  if (typeof registerAuthRoutes !== "function") {
    throw new Error("registerAuthRoutes introuvable dans auth.ts");
  }
  (registerAuthRoutes as (a: unknown) => void)(app);
  return { limiterKeys, routes, sendVerificationEmail };
}

describe("durcissement de /register et /verify-register (BUG-L28)", () => {
  it("borne /register PAR ADRESSE cible, pas seulement par IP", async () => {
    const { routes, limiterKeys, sendVerificationEmail } = buildHandlers({
      blockedKeys: ["register:email:"],
    });
    const handler = routes.get("/register") as Handler;

    const res = await handler(
      makeContext({
        email: "Cible@X.fr",
        password: "12345678",
        username: "testeur",
      })
    );

    expect(res.status).toBe(429);
    // Clé normalisée : la casse ne permet pas de changer de seau.
    expect(limiterKeys).toContain("register:email:cible@x.fr");
    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });

  it("n'envoie aucun code quand le verrou d'essais est encore vivant", async () => {
    const { routes, sendVerificationEmail } = buildHandlers({
      generatedCode: null,
    });
    const handler = routes.get("/register") as Handler;

    const res = await handler(
      makeContext({
        email: "cible@x.fr",
        password: "12345678",
        username: "testeur",
      })
    );

    expect(res.status).toBe(429);
    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });

  it("borne /verify-register par IP ET par adresse cible", async () => {
    for (const blockedKey of [
      "verify-register:ip:",
      "verify-register:email:",
    ]) {
      const { routes, limiterKeys } = buildHandlers({
        blockedKeys: [blockedKey],
      });
      const handler = routes.get("/verify-register") as Handler;

      const res = await handler(
        makeContext({
          code: "123456",
          email: "cible@x.fr",
          password: "12345678",
          username: "testeur",
        })
      );

      expect(res.status, blockedKey).toBe(429);
      const expectedKey =
        blockedKey === "verify-register:ip:"
          ? "verify-register:ip:127.0.0.1"
          : "verify-register:email:cible@x.fr";
      expect(limiterKeys).toContain(expectedKey);
    }
  });

  it("traite la violation UNIQUE 23505 comme un refus métier, pas un 500", async () => {
    const { routes } = buildHandlers({
      insertError: Object.assign(new Error("duplicate key value"), {
        code: "23505",
      }),
    });
    const handler = routes.get("/verify-register") as Handler;

    const res = await handler(
      makeContext({
        code: "123456",
        email: "cible@x.fr",
        password: "12345678",
        username: "testeur",
      })
    );

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: "Impossible de créer le compte avec ces informations.",
    });
  });

  it("détecte aussi un 23505 porté par la cause du driver", async () => {
    const { routes } = buildHandlers({
      insertError: new Error("insert failed", {
        cause: { code: "23505" },
      }),
    });
    const handler = routes.get("/verify-register") as Handler;

    const res = await handler(
      makeContext({
        code: "123456",
        email: "cible@x.fr",
        password: "12345678",
        username: "testeur",
      })
    );

    expect(res.status).toBe(400);
  });
});

describe("codes OTP — pas de remise à zéro abusive (BUG-L28)", () => {
  it("conserve le compteur d'essais lors d'une réémission dans la fenêtre", () => {
    const source = readFileSync(path.join(ROOT, "config.ts"), "utf8");

    expect(source).not.toContain("INSERT OR REPLACE INTO verification_codes");
    expect(source).toContain(
      "attempts = CASE WHEN verification_codes.expires_at <= ? THEN 0 ELSE verification_codes.attempts END"
    );
    // Un code verrouillé survit jusqu'à expiration au lieu d'être supprimé.
    expect(source).not.toContain("OR attempts >= ?");
  });
});

const REGISTER_ALIASES = [
  "/register",
  "/v1/register",
  "/api/register",
  "/api/vibe/register",
];
const VERIFY_ALIASES = [
  "/verify-register",
  "/v1/verify-register",
  "/api/verify-register",
  "/api/vibe/verify-register",
];

const LONG_PASSWORD = "x".repeat(PASSWORD_MAX_LENGTH + 1);

describe("politique de mot de passe partagée (auth-password-policy)", () => {
  it("borne la longueur minimale et maximale", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(checkPasswordPolicy("")).not.toBeNull();
    expect(checkPasswordPolicy("a")).not.toBeNull();
    expect(checkPasswordPolicy("1234567")).not.toBeNull();
    expect(checkPasswordPolicy("12345678")).toBeNull();
    expect(checkPasswordPolicy("x".repeat(PASSWORD_MAX_LENGTH))).toBeNull();
    expect(checkPasswordPolicy(LONG_PASSWORD)).not.toBeNull();
    expect(checkPasswordPolicy(42)).not.toBeNull();
  });

  it("mesure la borne bcrypt en octets UTF-8, pas en unités UTF-16", () => {
    // 30 emojis = 120 octets : `password.length` vaut 60 (unités UTF-16) et
    // laissait passer un mot de passe que bcrypt tronquait.
    expect(checkPasswordPolicy("😀".repeat(30))).not.toBeNull();
    // 20 emojis = 80 octets : encore au-delà de la limite bcrypt.
    expect(checkPasswordPolicy("😀".repeat(20))).not.toBeNull();
    // 16 emojis = 64 octets : admis.
    expect(checkPasswordPolicy("😀".repeat(16))).toBeNull();
  });
});

describe("inscription Hono — /register et alias", () => {
  it("refuse moins de 8 caractères AVANT l'envoi de l'OTP", async () => {
    const { routes, sendVerificationEmail } = buildHandlers();
    for (const alias of REGISTER_ALIASES) {
      const handler = routes.get(alias);
      expect(handler, `handler absent pour ${alias}`).toBeTruthy();
      for (const password of ["", "a", "1234567", LONG_PASSWORD]) {
        const res = await (handler as Handler)(
          makeContext({ email: "nouveau@x.fr", password, username: "testeur" })
        );
        expect(res.status, `${alias} avec ${JSON.stringify(password)}`).toBe(
          400
        );
      }
    }
    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });

  it("accepte 8 caractères et poursuit vers l'OTP", async () => {
    const { routes, sendVerificationEmail } = buildHandlers();
    for (const alias of REGISTER_ALIASES) {
      const handler = routes.get(alias) as Handler;
      const res = await handler(
        makeContext({
          email: "nouveau@x.fr",
          password: "12345678",
          username: "testeur",
        })
      );
      expect(res.status, alias).toBe(200);
      expect(res.body.status).toBe("verification_required");
    }
    expect(sendVerificationEmail).toHaveBeenCalledTimes(
      REGISTER_ALIASES.length
    );
  });

  it("refuse un pseudonyme purement numérique avant l'envoi de l'OTP", async () => {
    // « 42 » se confondrait avec l'ID 42 dans les colonnes polymorphes : un
    // compte qui le choisit lirait les clés, fichiers et quotas de la victime.
    const { routes, sendVerificationEmail } = buildHandlers();
    for (const alias of REGISTER_ALIASES) {
      const handler = routes.get(alias) as Handler;
      for (const username of ["42", "007", "1234567890"]) {
        const res = await handler(
          makeContext({
            email: "attaquant@x.fr",
            password: "12345678",
            username,
          })
        );
        expect(res.status, `${alias} avec ${username}`).toBe(400);
      }
    }
    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });
});

describe("validation Hono — /verify-register et alias", () => {
  it("refuse moins de 8 caractères", async () => {
    const { routes } = buildHandlers();
    for (const alias of VERIFY_ALIASES) {
      const handler = routes.get(alias) as Handler;
      for (const password of ["", "a", "1234567", LONG_PASSWORD]) {
        const res = await handler(
          makeContext({
            code: "123456",
            email: "nouveau@x.fr",
            password,
            username: "testeur",
          })
        );
        expect(res.status, `${alias} avec ${JSON.stringify(password)}`).toBe(
          400
        );
      }
    }
  });

  it("accepte 8 caractères et crée le compte", async () => {
    const { routes } = buildHandlers();
    for (const alias of VERIFY_ALIASES) {
      const handler = routes.get(alias) as Handler;
      const res = await handler(
        makeContext({
          code: "123456",
          email: "nouveau@x.fr",
          password: "12345678",
          username: "testeur",
        })
      );
      expect(res.status, alias).toBe(200);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.token).toBe("string");
    }
  });
});

describe("pas de régression connexion ni changement de mot de passe", () => {
  it("la connexion accepte toujours un mot de passe valide", async () => {
    const { routes } = buildHandlers();
    const handler = routes.get("/login") as Handler;
    const res = await handler(
      makeContext({ identifier: "testeur", password: "un-mot-de-passe" })
    );
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it("le changement de mot de passe garde le minimum et gagne la borne maximale", async () => {
    const { routes } = buildHandlers();
    const handler = routes.get("/update-profile") as Handler;
    const tropCourt = await handler(
      makeContext({ currentPassword: "ancien-mdp", password: "1234567" })
    );
    expect(tropCourt.status).toBe(400);
    const tropLong = await handler(
      makeContext({ currentPassword: "ancien-mdp", password: LONG_PASSWORD })
    );
    expect(tropLong.status).toBe(400);
    const valide = await handler(
      makeContext({ currentPassword: "ancien-mdp", password: "nouveau-mdp" })
    );
    expect(valide.status).toBe(200);
  });
});

describe("énumération et brute-force sur /login", () => {
  const GENERIC_BODY = { error: "Identifiants invalides." };

  async function attemptLogin(options: BuildOptions) {
    const { routes } = buildHandlers(options);
    const handler = routes.get("/login") as Handler;
    return await handler(
      makeContext({ identifier: "testeur", password: "un-mot-de-passe" })
    );
  }

  it("renvoie une réponse identique pour compte inexistant, mot de passe faux et compte bloqué", async () => {
    const absent = await attemptLogin({ loginRows: [] });
    const wrongPassword = await attemptLogin({ passwordMatches: false });
    const blocked = await attemptLogin({
      loginRows: [{ ...DEFAULT_LOGIN_ROWS[0], is_blocked: true }],
      passwordMatches: true,
    });

    for (const res of [absent, wrongPassword, blocked]) {
      // Même code HTTP et même corps : rien ne distingue les trois cas, donc
      // aucune énumération possible.
      expect(res.status).toBe(401);
      expect(res.body).toEqual(GENERIC_BODY);
      expect(res.body).not.toHaveProperty("accountNotFound");
      expect(res.body).not.toHaveProperty("invalidPassword");
      expect(res.body).not.toHaveProperty("blocked");
    }
  });

  it("borne les tentatives PAR COMPTE, pas seulement par IP", async () => {
    const { routes, limiterKeys } = buildHandlers({
      blockedKeys: ["login:account:testeur"],
    });
    const handler = routes.get("/login") as Handler;
    const res = await handler(
      makeContext({ identifier: "testeur", password: "un-mot-de-passe" })
    );
    expect(res.status).toBe(429);
    // Un pool d'IP ne contourne pas cette borne : la clé porte le compte.
    expect(limiterKeys).toContain("login:account:testeur");
  });

  it("borne la vérification du mot de passe actuel dans /update-profile", async () => {
    const { routes, limiterKeys } = buildHandlers({
      blockedKeys: ["update-profile:pwd:u1"],
    });
    const handler = routes.get("/update-profile") as Handler;
    const res = await handler(
      makeContext({ currentPassword: "ancien-mdp", password: "nouveau-mdp" })
    );
    expect(res.status).toBe(429);
    expect(limiterKeys).toContain("update-profile:pwd:u1");
  });
});
