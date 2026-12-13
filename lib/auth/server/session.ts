import "server-only";

import { SignJWT } from "jose";
import { classifyClientIp } from "@/auth-login-security";
import { requireMaiJwtSecret } from "@/lib/auth/jwt-secret";
import { assertTimingEqualizerCost } from "@/lib/auth/password-hashing";
import {
  MAI_SESSION_AUDIENCES,
  MAI_SESSION_ISSUER,
  MAI_SESSION_TOKEN_TYPE,
} from "@/lib/auth/session-claims";
import { hashSessionToken } from "@/lib/auth/session-revocation";
import { dbReady, getRawClient } from "@/lib/db/queries/connection";

function getJwtSecret(): Uint8Array {
  return requireMaiJwtSecret();
}

// Durée de vie unique du produit, alignée sur le backend historique (`7d`) et
// sur le `maxAge` du cookie. Le signataire Next émettait 30 j sans rotation :
// un jeton révoqué restait rejouable presque un mois.
export const SESSION_TOKEN_LIFETIME = "7d";

/**
 * Revendications d'origine des jetons de session.
 *
 * Sans `iss`/`aud`, un JWT signé avec `MAI_JWT_SECRET` pour n'importe quel
 * autre usage (service interne, preview, autre application du même domaine)
 * était accepté comme session. L'émetteur Next les pose désormais
 * systématiquement ; `apps/site` les exige.
 *
 * Les vérificateurs (hôte ET `apps/site`) les exigent désormais, ainsi que
 * `typ`, `jti` et `ver` : un jeton d'un autre usage signé avec le même secret
 * — SSE, Vibe local, déverrouillage PIN — n'est plus accepté comme session.
 * Les jetons émis AVANT ce changement n'en portent pas : une session d'avant
 * déploiement est refusée et l'utilisateur se reconnecte une fois (durée de
 * vie 7 j, aucun jeton ne survit au-delà).
 */
export {
  MAI_SESSION_AUDIENCES,
  MAI_SESSION_ISSUER,
} from "@/lib/auth/session-claims";

// L'égaliseur de temps doit partager le coût du hachage réel : une dérive
// rouvre l'oracle d'énumération de comptes.
assertTimingEqualizerCost();

/**
 * Signe un JWT de session avec son identifiant unique (`jti`) et la version de
 * session du compte (`ver`).
 *
 * `jti` permet de révoquer UNE session sans conserver le jeton en clair ;
 * `ver` permet de révoquer TOUTES les sessions d'un compte en incrémentant
 * `users.token_version` (changement de mot de passe, blocage, déconnexion
 * globale, suppression).
 */
export async function signUserToken(
  payload: Record<string, unknown>,
  options?: { tokenVersion?: number }
): Promise<string> {
  const jti =
    typeof payload.jti === "string" && payload.jti
      ? payload.jti
      : globalThis.crypto.randomUUID();
  const tokenVersion = Number(options?.tokenVersion ?? payload.ver ?? 0);
  return new SignJWT({
    ...payload,
    jti,
    // `typ` est un claim, pas seulement l'en-tête protégé : c'est ce que le
    // vérificateur de session exige pour distinguer un jeton SSE ou Vibe.
    typ: MAI_SESSION_TOKEN_TYPE,
    ver: tokenVersion,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(MAI_SESSION_ISSUER)
    .setAudience([...MAI_SESSION_AUDIENCES])
    .setIssuedAt()
    .setExpirationTime(SESSION_TOKEN_LIFETIME)
    .sign(getJwtSecret());
}

/** Lit le `jti` d'un jeton qu'on vient d'émettre (aucune vérification : c'est
 *  notre propre signature, et seules les valeurs internes sont lues). */
function readTokenJti(token: string): string | null {
  try {
    const encoded = token.split(".")[1];
    if (!encoded) return null;
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as { jti?: unknown };
    return typeof parsed.jti === "string" && parsed.jti ? parsed.jti : null;
  } catch {
    return null;
  }
}

export function parseUserAgent(ua: string) {
  const uaLower = (ua || "").toLowerCase();
  let os = "linux";
  let osVersion = "Linux";

  if (uaLower.includes("iphone")) {
    os = "apple";
    osVersion = "iPhone (iOS)";
  } else if (uaLower.includes("ipad")) {
    os = "apple";
    osVersion = "iPad (iPadOS)";
  } else if (uaLower.includes("mac os") || uaLower.includes("macintosh")) {
    os = "apple";
    osVersion = "macOS";
  } else if (
    uaLower.includes("windows nt 10.0") ||
    uaLower.includes("windows 11") ||
    uaLower.includes("windows 10")
  ) {
    os = "microsoft";
    osVersion = "Windows 10/11";
  } else if (uaLower.includes("win")) {
    os = "microsoft";
    osVersion = "Windows";
  } else if (uaLower.includes("android")) {
    os = "google";
    osVersion = "Android";
  } else if (uaLower.includes("ubuntu")) {
    os = "linux";
    osVersion = "Ubuntu Linux";
  } else if (uaLower.includes("debian")) {
    os = "linux";
    osVersion = "Debian Linux";
  } else if (uaLower.includes("fedora")) {
    os = "linux";
    osVersion = "Fedora Linux";
  }

  let model = "Navigateur Web";
  let version = "";

  if (uaLower.includes("mai-cli") || uaLower.includes("mai cli")) {
    model = "mAI CLI";
    version = "Terminal";
  } else if (uaLower.includes("firefox")) {
    model = "Firefox";
    const m = ua.match(/Firefox\/(\d+(\.\d+)?)/);
    if (m) version = m[1];
  } else if (uaLower.includes("chrome") && !uaLower.includes("edg")) {
    model = "Chrome";
    const m = ua.match(/Chrome\/(\d+(\.\d+)?)/);
    if (m) version = m[1];
  } else if (uaLower.includes("edg")) {
    model = "Edge";
    const m = ua.match(/Edg\/(\d+(\.\d+)?)/);
    if (m) version = m[1];
  } else if (uaLower.includes("safari") && !uaLower.includes("chrome")) {
    model = "Safari";
    const m = ua.match(/Version\/(\d+(\.\d+)?)/);
    if (m) version = m[1];
  }

  return {
    device_model: model,
    device_name: `${osVersion} · ${model}`,
    device_version: version,
    os,
  };
}

/**
 * Enregistre un appareil connecté SANS jamais persister le JWT.
 *
 * La table `connected_devices` contenait le jeton complet en clair : une fuite
 * de base (ou une lecture support) suffisait à rejouer n'importe quelle session.
 * Seules l'empreinte SHA-256 et le `jti` sont stockés — le premier pour
 * reconnaître l'appareil courant, le second pour révoquer une session précise
 * (`DELETE /v1/devices/:id`). Une clé API n'est jamais un appareil : c'est un
 * identifiant de programme, pas une session navigateur.
 */
export async function recordConnectedDevice(params: {
  ip: string;
  token: string;
  userAgent: string;
  userId: string;
}): Promise<void> {
  if (!params.token) return;
  // Une clé API (`mai-…`) ne doit jamais entrer dans `connected_devices` : le
  // handler `GET /v1/devices` le faisait, exposant la clé en clair.
  if (/^(mai|mproject)_?/i.test(params.token) && !params.token.includes(".")) {
    return;
  }
  try {
    await dbReady();
    const sql = getRawClient();
    if (!sql) return;

    const tokenHash = `sha256:${hashSessionToken(params.token)}`;
    const jti = readTokenJti(params.token);
    // Une IP privée ou illisible ne doit pas être présentée comme une adresse
    // publique : `classifyClientIp` renvoie `Local` ou `Inconnue`.
    const connectionIp = classifyClientIp(params.ip).ip;

    const existing = await sql`
      SELECT id FROM connected_devices
      WHERE token = ${tokenHash} OR token_hash = ${tokenHash}
      LIMIT 1
    `.catch(() => []);

    if (existing.length === 0) {
      const { os, device_model, device_version, device_name } = parseUserAgent(
        params.userAgent || ""
      );
      await sql`
        INSERT INTO connected_devices (user_id, token, token_hash, token_jti, os, device_model, device_version, ip_address, device_name, last_active)
        VALUES (${params.userId}::text, ${tokenHash}, ${tokenHash}, ${jti}, ${os}, ${device_model}, ${device_version}, ${connectionIp}, ${device_name}, NOW())
      `.catch(() => {});
    } else {
      await sql`
        UPDATE connected_devices
        SET last_active = NOW(), token_jti = COALESCE(${jti}, token_jti)
        WHERE token_hash = ${tokenHash} OR token = ${tokenHash}
      `.catch(() => {});
    }
  } catch (err) {
    console.warn("[server-auth] Erreur enregistrement connected_device:", err);
  }
}

export async function trySignRefreshedToken(params: {
  avatarUrl?: string | null;
  email: string;
  id: string;
  phone?: string | null;
  tier: string;
  tokenVersion?: number;
  username: string;
}): Promise<string | undefined> {
  if (!(process.env.MAI_JWT_SECRET || process.env.JWT_SECRET)) {
    return undefined;
  }
  try {
    return await signUserToken(
      {
        avatarUrl: params.avatarUrl || null,
        email: params.email,
        id: params.id,
        phone: params.phone || "",
        sub: params.id,
        tier: params.tier,
        username: params.username,
      },
      { tokenVersion: params.tokenVersion }
    );
  } catch {
    return undefined;
  }
}
