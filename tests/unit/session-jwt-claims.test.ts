import { SignJWT } from "jose";
import { beforeEach, describe, expect, it } from "vitest";
import { verifyJwtPayload } from "@/lib/auth/session";

const SECRET = "test-secret-at-least-32-bytes-long!!";

function sign(
  claims: Record<string, unknown>,
  options: { issuedAt?: Date | number; expiresIn?: string | number } = {}
): Promise<string> {
  let token = new SignJWT({
    jti: "jti-test",
    typ: "JWT",
    ver: 0,
    ...claims,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer("mai")
    .setAudience(["mai-web"]);
  // Une `exp` explicite dans les claims fait autorité : sans cette condition,
  // `setExpirationTime` l'écrasait et le test de durée de vie ne testait rien.
  if (claims.exp === undefined || options.expiresIn !== undefined) {
    token = token.setExpirationTime(options.expiresIn ?? "1h");
  }
  if (options.issuedAt !== undefined) {
    token = token.setIssuedAt(options.issuedAt);
  }
  return token.sign(new TextEncoder().encode(SECRET));
}

describe("Claims de session — borne exp − iat inconditionnelle (F-08)", () => {
  beforeEach(() => {
    process.env.MAI_JWT_SECRET = SECRET;
  });

  it("refuse un jeton sans `iat`", async () => {
    const token = await sign({ email: "a@example.com", sub: "1" });
    expect(await verifyJwtPayload(token)).toBeNull();
  });

  it("refuse une durée de vie supérieure au maximum, même bien signée", async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await sign(
      { email: "a@example.com", sub: "1", exp: now + 30 * 24 * 60 * 60 },
      { issuedAt: now }
    );
    expect(await verifyJwtPayload(token)).toBeNull();
  });

  it("accepte un jeton de 7 jours émis maintenant", async () => {
    const token = await sign(
      { email: "a@example.com", sub: "1" },
      {
        expiresIn: "7d",
        issuedAt: Math.floor(Date.now() / 1000),
      }
    );
    const payload = await verifyJwtPayload(token);
    expect(payload?.sub).toBe("1");
  });
});

describe("Nature du jeton — séparation session / SSE (M-02)", () => {
  beforeEach(() => {
    process.env.MAI_JWT_SECRET = SECRET;
  });

  it("refuse un jeton SSE signé avec le même secret", async () => {
    // Même clé, même algorithme : seul `typ` distingue le jeton de flux du
    // jeton de session. Sans ce contrôle, un jeton SSE rejoué en cookie
    // ouvrait une session.
    const sseToken = await new SignJWT({ typ: "sse_stream" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("1")
      .setJti("sse-jti")
      .setIssuedAt()
      .setExpirationTime("60s")
      .sign(new TextEncoder().encode(SECRET));
    expect(await verifyJwtPayload(sseToken)).toBeNull();
  });

  it("refuse un jeton sans `iss` / `aud`", async () => {
    const token = await new SignJWT({ jti: "j", sub: "1", typ: "JWT", ver: 0 })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode(SECRET));
    expect(await verifyJwtPayload(token)).toBeNull();
  });

  it("refuse un jeton sans `jti` ou sans `ver`", async () => {
    const noJti = await sign({ jti: undefined, sub: "1" });
    const noVer = await sign({ ver: undefined, sub: "1" });
    expect(await verifyJwtPayload(noJti)).toBeNull();
    expect(await verifyJwtPayload(noVer)).toBeNull();
  });
});

describe("Version de session — absence de `ver` vaut 0 (M-06)", () => {
  beforeEach(() => {
    process.env.MAI_JWT_SECRET = SECRET;
  });

  it("refuse un jeton sans `ver` (le claim est obligatoire)", async () => {
    const token = await sign({ ver: undefined, sub: "1" });
    expect(await verifyJwtPayload(token)).toBeNull();
  });
});

describe("Version de session non numérique rejetée fail-closed (I-02)", () => {
  it("refuse tout JWT dont `ver` est une chaîne, négatif, décimal ou null", async () => {
    process.env.MAI_JWT_SECRET = SECRET;
    const now = Math.floor(Date.now() / 1000);
    const enc = new TextEncoder().encode(SECRET);

    for (const badVer of ["abc", -1, 1.5, null, Number.NaN] as const) {
      const token = await new SignJWT({
        jti: "j-bad-ver",
        sub: "1",
        typ: "JWT",
        ver: badVer,
      })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt(now)
        .setExpirationTime(now + 3600)
        .sign(enc);
      expect(await verifyJwtPayload(token)).toBeNull();
    }
  });
});
