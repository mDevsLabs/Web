import { jwtVerify } from "jose";
import { NextRequest, NextResponse } from "next/server";
import { MAI_SESSION_COOKIE, readSessionCookie } from "./session-cookie";

/**
 * Vérification serveur de la session mAI (JWT HS256 signé par l'hôte Next).
 * L'identité provient exclusivement du token signé — jamais d'un en-tête ou
 * d'un champ fourni par le client.
 *
 * Un JWT signé avec le MÊME secret pour un autre usage (service interne,
 * preview, autre application) ne doit pas être une session ici. La vérification
 * impose donc l'émetteur, l'audience et un type `JWT` :
 *
 *  - `iss` vaut `mai` (posé par `signUserToken` dans `lib/auth/server-auth.ts`) ;
 *  - `aud` contient `apps/site` (l'émetteur pose `["mai-web", "apps/site"]`) ;
 *  - `exp` et `sub` sont obligatoires.
 *
 * Transition : les jetons émis avant l'ajout de `iss`/`aud` sont refusés. La
 * durée de vie est de 7 jours et le cookie suit : un utilisateur se reconnecte
 * au plus une fois, aucun jeton ne survit à la fenêtre.
 */

const SESSION_ISSUER = "mai";
const SESSION_AUDIENCE = "apps/site";

export const SESSION_TIERS = ["Free", "Plus", "Pro", "Max"] as const;
export type SessionTier = (typeof SESSION_TIERS)[number];

export type SessionIdentity = {
  userId: string;
  tier: SessionTier;
};

/**
 * `tier` est une donnée de présentation, jamais une autorisation : un jeton
 * qui porte une valeur arbitraire ne doit rien élargir. Toute valeur illisible
 * (ou l'alias hérité `gratuit`) retombe sur `Free`.
 */
export function normalizeSessionTier(value: unknown): SessionTier {
  if (typeof value !== "string") return "Free";
  const candidate = value.trim().toLowerCase();
  if (candidate === "gratuit") return "Free";
  for (const tier of SESSION_TIERS) {
    if (tier.toLowerCase() === candidate) return tier;
  }
  return "Free";
}

function getSecret(): Uint8Array | null {
  const secret = process.env.MAI_JWT_SECRET;
  if (!secret) return null;
  return new TextEncoder().encode(secret);
}

export async function verifyMaiSessionToken(
  token: string | null | undefined
): Promise<SessionIdentity | null> {
  const secret = getSecret();
  if (!secret || !token) return null;
  try {
    const { payload, protectedHeader } = await jwtVerify(token, secret, {
      algorithms: ["HS256"],
      audience: SESSION_AUDIENCE,
      issuer: SESSION_ISSUER,
      requiredClaims: ["aud", "exp", "iss", "sub"],
    });
    // Un jeton dont le type est explicitement autre chose qu'un JWT (ex. un
    // JOSE général) n'est pas une session. Absent = JWT par défaut.
    if ((protectedHeader.typ ?? "JWT").toUpperCase() !== "JWT") return null;
    const userId = typeof payload.sub === "string" ? payload.sub.trim() : "";
    if (!userId) return null;
    return {
      tier: normalizeSessionTier(payload.tier),
      userId,
    };
  } catch {
    return null;
  }
}

function extractToken(req: NextRequest): string {
  // Les clients API peuvent encore fournir un Bearer explicite ; les pages du
  // site, elles, s'appuient sur le cookie httpOnly `mai_session_token`.
  const authHeader = req.headers.get("authorization") || "";
  const bearer = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (bearer) return bearer;
  return req.cookies.get(MAI_SESSION_COOKIE)?.value || "";
}

export type SessionAuthResult =
  | { ok: true; identity: SessionIdentity }
  | { ok: false; response: NextResponse };

export async function authenticateSession(
  req: NextRequest
): Promise<SessionAuthResult> {
  const identity = await verifyMaiSessionToken(extractToken(req));
  if (!identity) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: {
            code: "unauthorized",
            message: "Session invalide ou expirée. Reconnectez-vous.",
          },
        },
        { status: 401 }
      ),
    };
  }
  return { identity, ok: true };
}

/** Pour les Server Actions : identité dérivée du cookie de session signé. */
export async function getSessionIdentity(): Promise<SessionIdentity | null> {
  return verifyMaiSessionToken(await readSessionCookie());
}

/**
 * En-tête `Authorization` sortant d'un relais.
 *
 * Les clients API externes peuvent fournir leur propre Bearer ; les pages du
 * site, elles, n'ont plus de jeton et s'appuient sur le cookie httpOnly.
 */
export async function resolveAuthorizationHeader(
  req: NextRequest
): Promise<string> {
  const header = (req.headers.get("authorization") || "").trim();
  if (header) return header;
  const token = await readSessionCookie();
  return token ? `Bearer ${token}` : "";
}
