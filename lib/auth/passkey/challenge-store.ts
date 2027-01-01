import "server-only";

import { randomBytes } from "node:crypto";
import { getRedisClient } from "@/lib/cache/redis-client";
import { isProductionEnvironment } from "@/lib/constants";
import { isServerlessPreview } from "@/lib/runtime/platform";

/**
 * Stockage éphémère à usage unique des défis cryptographiques WebAuthn (5 min).
 *
 * Chaque défi est lié à un `userId`, un `flow` (`register` | `authenticate`),
 * une origine et un `rpId`, puis consommé atomiquement (`getDel`) afin
 * d'interdire tout rejeu. En production, Redis est obligatoire (fail-closed).
 */

export const PASSKEY_CHALLENGE_TTL_S = 5 * 60;
const CHALLENGE_REDIS_PREFIX = "mai:auth:passkey:challenge:";

export type PasskeyChallengeFlow = "authenticate" | "register";

export type StoredPasskeyChallenge = {
  challenge: string;
  flow: PasskeyChallengeFlow;
  name?: string;
  origin: string;
  rpId: string;
  userId: string;
};

const devMemoryChallenges = new Map<
  string,
  { expiresAt: number; payload: StoredPasskeyChallenge }
>();
const MAX_DEV_CHALLENGES = 1000;

function cleanupDevChallenges(now: number): void {
  for (const [key, entry] of devMemoryChallenges) {
    if (now >= entry.expiresAt) {
      devMemoryChallenges.delete(key);
    }
  }
  while (devMemoryChallenges.size >= MAX_DEV_CHALLENGES) {
    const oldest = devMemoryChallenges.keys().next().value;
    if (!oldest) {
      break;
    }
    devMemoryChallenges.delete(oldest);
  }
}

export async function createPasskeyChallenge(params: {
  flow: PasskeyChallengeFlow;
  name?: string;
  origin: string;
  rpId: string;
  userId: string;
}): Promise<{ challenge: string; challengeId: string } | null> {
  const challenge = randomBytes(32).toString("base64url");
  const challengeId = randomBytes(16).toString("base64url");
  const payload: StoredPasskeyChallenge = {
    challenge,
    flow: params.flow,
    ...(params.name ? { name: params.name } : {}),
    origin: params.origin,
    rpId: params.rpId,
    userId: params.userId,
  };

  const redisKey = `${CHALLENGE_REDIS_PREFIX}${params.flow}:${challengeId}`;
  const redis = await getRedisClient().catch(() => null);
  if (redis?.isReady) {
    try {
      const ok = await redis.set(redisKey, JSON.stringify(payload), {
        EX: PASSKEY_CHALLENGE_TTL_S,
        NX: true,
      });
      return ok === "OK" ? { challenge, challengeId } : null;
    } catch {
      return null;
    }
  }

  // En production, fail-closed : un défi en mémoire locale casserait en
  // multi-instances et affaiblirait l'unicité de consommation. Seules les
  // previews serverless (Cloudflare / Netlify) tolèrent ce repli borné.
  if (isProductionEnvironment && !isServerlessPreview()) {
    return null;
  }

  const now = Date.now();
  cleanupDevChallenges(now);
  devMemoryChallenges.set(redisKey, {
    expiresAt: now + PASSKEY_CHALLENGE_TTL_S * 1000,
    payload,
  });
  return { challenge, challengeId };
}

export async function consumePasskeyChallenge(params: {
  challengeId: string;
  flow: PasskeyChallengeFlow;
  userId: string;
}): Promise<StoredPasskeyChallenge | null> {
  if (!(params.challengeId && params.userId)) {
    return null;
  }
  const redisKey = `${CHALLENGE_REDIS_PREFIX}${params.flow}:${params.challengeId}`;
  const redis = await getRedisClient().catch(() => null);

  let parsed: StoredPasskeyChallenge | null = null;
  if (redis?.isReady) {
    const raw = await redis.getDel(redisKey).catch(() => null);
    if (!raw) {
      return null;
    }
    try {
      parsed = JSON.parse(raw) as StoredPasskeyChallenge;
    } catch {
      return null;
    }
  } else {
    if (isProductionEnvironment && !isServerlessPreview()) {
      return null;
    }
    const entry = devMemoryChallenges.get(redisKey);
    devMemoryChallenges.delete(redisKey);
    if (!entry || Date.now() >= entry.expiresAt) {
      return null;
    }
    parsed = entry.payload;
  }

  if (
    !parsed ||
    parsed.flow !== params.flow ||
    parsed.userId !== params.userId ||
    typeof parsed.challenge !== "string" ||
    typeof parsed.origin !== "string" ||
    typeof parsed.rpId !== "string"
  ) {
    return null;
  }
  return parsed;
}
