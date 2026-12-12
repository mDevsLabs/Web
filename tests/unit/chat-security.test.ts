import { createHash } from "node:crypto";
import { decodeJwt, SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  generateChatPinResetCode,
  hashChatPin,
  hashChatPinResetCode,
  isLegacyChatPinHash,
  verifyChatPin,
} from "@/lib/chat/pin-hash";
import { isValidChatPin, sanitizeChatPinInput } from "@/lib/chat/pin-rules";
import {
  chatUnlockCookieAttributes,
  chatUnlockCookieName,
} from "@/lib/chat/unlock-cookie-name";
import {
  createChatUnlockToken,
  verifyChatUnlockToken,
} from "@/lib/chat/unlock-token";

const CHAT_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "user-test";
const PIN_VERSION = 3;

/** Reproduit le hachage hérité (SHA-256 nu) pour tester la migration douce. */
function legacyPinHash(pin: string): string {
  return createHash("sha256").update(pin, "utf8").digest("hex");
}

describe("règles de PIN", () => {
  it("accepte uniquement 4 à 6 chiffres", () => {
    expect(isValidChatPin("1234")).toBe(true);
    expect(isValidChatPin("12345")).toBe(true);
    expect(isValidChatPin("123456")).toBe(true);
    expect(isValidChatPin("123")).toBe(false);
    expect(isValidChatPin("1234567")).toBe(false);
    expect(isValidChatPin("12a4")).toBe(false);
    expect(isValidChatPin("")).toBe(false);
    expect(isValidChatPin(null)).toBe(false);
  });

  it("nettoie la saisie sans dépasser 6 chiffres", () => {
    expect(sanitizeChatPinInput("12a3 4-5")).toBe("12345");
    expect(sanitizeChatPinInput("1234567")).toBe("123456");
  });
});

describe("hachage scrypt du PIN", () => {
  it("sel aléatoire : deux hachages du même PIN diffèrent", async () => {
    const first = await hashChatPin("1234");
    const second = await hashChatPin("1234");
    expect(first).toMatch(
      /^scrypt\$\d+\$\d+\$\d+\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/
    );
    expect(first).not.toBe(second);
  });

  it("vérifie le PIN sans accepter une valeur voisine", async () => {
    const hash = await hashChatPin("123456");
    expect(await verifyChatPin("123456", hash)).toBe(true);
    expect(await verifyChatPin("123457", hash)).toBe(false);
    expect(await verifyChatPin("", hash)).toBe(false);
  });

  it("refuse un hash de forme inconnue au lieu de le laisser passer", async () => {
    expect(await verifyChatPin("1234", "")).toBe(false);
    expect(await verifyChatPin("1234", "$argon2id$v=19$m=1")).toBe(false);
  });
});

describe("migration douce des hashes hérités", () => {
  it("vérifie encore un ancien SHA-256 et le signale comme hérité", async () => {
    const legacy = legacyPinHash("4321");
    expect(isLegacyChatPinHash(legacy)).toBe(true);
    expect(await verifyChatPin("4321", legacy)).toBe(true);
    expect(await verifyChatPin("1234", legacy)).toBe(false);
  });

  it("un hash ré-encodé n'est plus hérité et garde la même vérification", async () => {
    const upgraded = await hashChatPin("4321");
    expect(isLegacyChatPinHash(upgraded)).toBe(false);
    expect(await verifyChatPin("4321", upgraded)).toBe(true);
  });
});

describe("code de réinitialisation", () => {
  it("génère toujours six chiffres", () => {
    for (let index = 0; index < 25; index += 1) {
      expect(generateChatPinResetCode()).toMatch(/^\d{6}$/);
    }
  });

  it("sépare les conversations dans le hash", () => {
    const otherChatId = "22222222-2222-4222-8222-222222222222";
    const first = hashChatPinResetCode({ chatId: CHAT_ID, code: "123456" });
    const second = hashChatPinResetCode({
      chatId: otherChatId,
      code: "123456",
    });
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(first).not.toBe(second);
  });
});

describe("cookie de déverrouillage", () => {
  it("porte le préfixe __Host- et les attributs stricts en production", () => {
    const name = chatUnlockCookieName(CHAT_ID, true);
    expect(name).toBe(`__Host-mai_chat_unlock_${CHAT_ID}`);
    expect(chatUnlockCookieAttributes(true)).toEqual({
      httpOnly: true,
      path: "/",
      sameSite: "lax",
      secure: true,
    });
    // `__Host-` interdit tout attribut `Domain` : il ne doit jamais apparaitre.
    expect(chatUnlockCookieAttributes(true)).not.toHaveProperty("domain");
  });

  it("reste en HTTP simple (sans préfixe) hors production", () => {
    expect(chatUnlockCookieName(CHAT_ID, false)).toBe(
      `mai_chat_unlock_${CHAT_ID}`
    );
    expect(chatUnlockCookieAttributes(false).secure).toBe(false);
  });
});

describe("jeton de déverrouillage", () => {
  let originalSecret: string | undefined;
  let originalJwtSecret: string | undefined;

  beforeEach(() => {
    originalSecret = process.env.MAI_JWT_SECRET;
    originalJwtSecret = process.env.JWT_SECRET;
    process.env.MAI_JWT_SECRET = "test-secret-at-least-32-bytes-long!!";
    delete process.env.JWT_SECRET;
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.MAI_JWT_SECRET;
    } else {
      process.env.MAI_JWT_SECRET = originalSecret;
    }
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  });

  it("signe et vérifie un jeton lié au chat, à l'utilisateur et à la version du PIN", async () => {
    const token = await createChatUnlockToken({
      chatId: CHAT_ID,
      pinVersion: PIN_VERSION,
      userId: USER_ID,
    });
    expect(token).toBeTruthy();

    expect(
      await verifyChatUnlockToken({
        chatId: CHAT_ID,
        pinVersion: PIN_VERSION,
        token,
        userId: USER_ID,
      })
    ).toBe(true);

    // Une seule version d'écart suffit : plus de comparaison d'horloge.
    expect(
      await verifyChatUnlockToken({
        chatId: CHAT_ID,
        pinVersion: PIN_VERSION + 1,
        token,
        userId: USER_ID,
      })
    ).toBe(false);

    expect(
      await verifyChatUnlockToken({
        chatId: CHAT_ID,
        pinVersion: PIN_VERSION,
        token,
        userId: "other-user",
      })
    ).toBe(false);
  });

  it("refuse un jeton de l'ancien format (version horodatée)", async () => {
    const legacyToken = await new SignJWT({
      cid: CHAT_ID,
      pv: 1_793_200_000_000,
      uid: USER_ID,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setAudience("mai-chat-unlock")
      .setIssuedAt()
      .setExpirationTime("12h")
      .sign(new TextEncoder().encode(process.env.MAI_JWT_SECRET));

    expect(
      await verifyChatUnlockToken({
        chatId: CHAT_ID,
        pinVersion: PIN_VERSION,
        token: legacyToken,
        userId: USER_ID,
      })
    ).toBe(false);
  });

  it("ne peut pas être rejoué comme jeton de session", async () => {
    const token = await createChatUnlockToken({
      chatId: CHAT_ID,
      pinVersion: PIN_VERSION,
      userId: USER_ID,
    });
    const payload = decodeJwt(token as string);
    // Le vérificateur de session exige `email` ou `sub` : le jeton de
    // déverrouillage n'en porte aucun des deux.
    expect(payload.sub).toBeUndefined();
    expect(payload.email).toBeUndefined();
    expect(payload.uid).toBe(USER_ID);
    expect(payload.pinv).toBe(PIN_VERSION);
    expect(payload.aud).toBe("mai-chat-unlock");
  });

  it("échoue fermé sans secret configuré", async () => {
    delete process.env.MAI_JWT_SECRET;
    delete process.env.JWT_SECRET;

    const token = await createChatUnlockToken({
      chatId: CHAT_ID,
      pinVersion: PIN_VERSION,
      userId: USER_ID,
    });
    expect(token).toBeNull();
    expect(
      await verifyChatUnlockToken({
        chatId: CHAT_ID,
        pinVersion: PIN_VERSION,
        token: "un-jeton-quelconque",
        userId: USER_ID,
      })
    ).toBe(false);
  });
});
