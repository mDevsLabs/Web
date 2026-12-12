import { SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * Un JWT signé avec `MAI_JWT_SECRET` pour un autre usage n'est pas une session
 * `apps/site`. La vérification exige `iss`, `aud`, `exp`, `sub` et un type JWT ;
 * `tier` retombe sur `Free` s'il n'appartient pas à l'enum.
 */

const SECRET = "test-secret-session-claims-mai";
const secret = new TextEncoder().encode(SECRET);

type SignOptions = {
  audience?: string | string[] | null;
  issuer?: string | null;
  typ?: string;
};

async function signToken(
  payload: Record<string, unknown>,
  options: SignOptions = {}
): Promise<string> {
  const {
    audience = ["mai-web", "apps/site"],
    issuer = "mai",
    typ = "JWT",
  } = options;
  let jwt = new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256", typ })
    .setIssuedAt()
    .setExpirationTime("1h");
  if (issuer) jwt = jwt.setIssuer(issuer);
  if (audience) jwt = jwt.setAudience(audience);
  return jwt.sign(secret);
}

describe("apps/site — vérification JWT stricte", () => {
  beforeAll(() => {
    process.env.MAI_JWT_SECRET = SECRET;
  });

  it("accepte un jeton porteur des revendications attendues", async () => {
    const { verifyMaiSessionToken } = await import(
      "../../apps/site/lib/session-auth"
    );
    const token = await signToken({ sub: "u_1", tier: "Pro" });
    await expect(verifyMaiSessionToken(token)).resolves.toEqual({
      tier: "Pro",
      userId: "u_1",
    });
  });

  it("rejette un jeton sans `iss` ni `aud`", async () => {
    const { verifyMaiSessionToken } = await import(
      "../../apps/site/lib/session-auth"
    );
    const token = await signToken(
      { sub: "u_1", tier: "Max" },
      { audience: null, issuer: null }
    );
    await expect(verifyMaiSessionToken(token)).resolves.toBeNull();
  });

  it("rejette un jeton destiné à une autre audience", async () => {
    const { verifyMaiSessionToken } = await import(
      "../../apps/site/lib/session-auth"
    );
    const token = await signToken(
      { sub: "u_1", tier: "Max" },
      { audience: "service-interne" }
    );
    await expect(verifyMaiSessionToken(token)).resolves.toBeNull();
  });

  it("rejette un émetteur différent", async () => {
    const { verifyMaiSessionToken } = await import(
      "../../apps/site/lib/session-auth"
    );
    const token = await signToken(
      { sub: "u_1", tier: "Max" },
      { issuer: "autre-service" }
    );
    await expect(verifyMaiSessionToken(token)).resolves.toBeNull();
  });

  it("rejette un type de jeton autre que JWT", async () => {
    const { verifyMaiSessionToken } = await import(
      "../../apps/site/lib/session-auth"
    );
    const token = await signToken({ sub: "u_1", tier: "Pro" }, { typ: "JOSE" });
    await expect(verifyMaiSessionToken(token)).resolves.toBeNull();
  });

  it("ramène un tier arbitraire sur Free et normalise les alias connus", async () => {
    const { verifyMaiSessionToken } = await import(
      "../../apps/site/lib/session-auth"
    );

    const arbitrary = await signToken({ sub: "u_1", tier: "Root" });
    await expect(verifyMaiSessionToken(arbitrary)).resolves.toEqual({
      tier: "Free",
      userId: "u_1",
    });

    const lowercase = await signToken({ sub: "u_2", tier: "plus" });
    await expect(verifyMaiSessionToken(lowercase)).resolves.toEqual({
      tier: "Plus",
      userId: "u_2",
    });
  });
});
