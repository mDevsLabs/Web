import { createECDH, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildVapidAuthorizationHeader,
  encryptWebPushPayload,
  redactPushEndpoint,
  validatePushSubscriptionInput,
} from "@/lib/notifications/push-crypto";
import { VIBE_NOTIFICATION_WITHOUT_TRANSPORT } from "@/lib/notifications/vibe-preferences";

function makeTestVapidKeys() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return {
    privateKey: ecdh.getPrivateKey().toString("base64url"),
    publicKey: ecdh.getPublicKey().toString("base64url"),
  };
}

function makeTestSubscription(
  endpoint = "https://fcm.googleapis.com/fcm/send/abc123"
) {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return {
    endpoint,
    keys: {
      auth: randomBytes(16).toString("base64url"),
      p256dh: ecdh.getPublicKey().toString("base64url"),
    },
  };
}

describe("Lot B2 — Web Push RFC 8291/8292, purge 410 et digest e-mail opt-in", () => {
  const ORIG_PUB = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const ORIG_PRIV = process.env.VAPID_PRIVATE_KEY;
  const ORIG_MCP = process.env.MCP_ENCRYPTION_KEY;
  const ORIG_JWT = process.env.MAI_JWT_SECRET;

  beforeEach(() => {
    const keys = makeTestVapidKeys();
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = keys.publicKey;
    process.env.VAPID_PRIVATE_KEY = keys.privateKey;
    process.env.MCP_ENCRYPTION_KEY =
      "cle-maitresse-push-test-minimum-32-octets!!";
    process.env.MAI_JWT_SECRET = "secret-jwt-digest-test-minimum-32-octets!!";
  });

  afterEach(() => {
    if (ORIG_PUB === undefined) delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    else process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = ORIG_PUB;
    if (ORIG_PRIV === undefined) delete process.env.VAPID_PRIVATE_KEY;
    else process.env.VAPID_PRIVATE_KEY = ORIG_PRIV;
    if (ORIG_MCP === undefined) delete process.env.MCP_ENCRYPTION_KEY;
    else process.env.MCP_ENCRYPTION_KEY = ORIG_MCP;
    if (ORIG_JWT === undefined) delete process.env.MAI_JWT_SECRET;
    else process.env.MAI_JWT_SECRET = ORIG_JWT;
    vi.restoreAllMocks();
  });

  it("valide une PushSubscription HTTPS publique et refuse HTTP / loopback / métadonnées cloud", () => {
    const valid = makeTestSubscription();
    expect(validatePushSubscriptionInput(valid).ok).toBe(true);

    expect(
      validatePushSubscriptionInput(
        makeTestSubscription("http://fcm.googleapis.com/send/1")
      ).ok
    ).toBe(false);
    expect(
      validatePushSubscriptionInput(
        makeTestSubscription("https://169.254.169.254/latest/meta-data")
      ).ok
    ).toBe(false);
    expect(
      validatePushSubscriptionInput(
        makeTestSubscription("https://127.0.0.1/push")
      ).ok
    ).toBe(false);
  });

  it("génère un en-tête VAPID ES256 valide, chiffre en aes128gcm et rédige l'endpoint dans les logs", () => {
    const vapid = makeTestVapidKeys();
    const sub = makeTestSubscription();
    const header = buildVapidAuthorizationHeader({
      endpoint: sub.endpoint,
      privateKeyBase64Url: vapid.privateKey,
      publicKeyBase64Url: vapid.publicKey,
      subject: "mailto:test@exemple.fr",
    });
    expect(header.startsWith("vapid t=")).toBe(true);
    expect(header).toContain(`, k=${vapid.publicKey}`);

    const encrypted = encryptWebPushPayload({
      authBase64Url: sub.keys.auth,
      p256dhBase64Url: sub.keys.p256dh,
      payload: JSON.stringify({ body: "Bonjour", link: "/", title: "mAI" }),
    });
    // Header aes128gcm (86 octets) + ciphertext + tag GCM (16 octets)
    expect(encrypted.length).toBeGreaterThan(86 + 16);

    const redacted = redactPushEndpoint(sub.endpoint);
    expect(redacted).not.toContain("abc123");
    expect(redacted.startsWith("https://fcm.googleapis.com/")).toBe(true);
  });

  it("désactive automatiquement une souscription en 410 et n'envoie rien en mode fantôme ou sans VAPID", async () => {
    const sub = makeTestSubscription();
    const { encrypt } = await import("@/lib/mcp/encryption");
    const encryptedKeys = encrypt(JSON.stringify(sub.keys), "push-sub:user-1");

    const disabledIds: string[] = [];
    vi.resetModules();
    vi.doMock("@/lib/db/queries/connection", () => ({
      dbReady: async () => ({
        select: () => ({
          from: () => ({
            where: () => ({
              orderBy: () => ({
                limit: async () => [
                  {
                    disabledAt: null,
                    endpoint: sub.endpoint,
                    id: "sub-1",
                    keysEncrypted: encryptedKeys,
                    userId: "user-1",
                  },
                ],
              }),
            }),
          }),
        }),
        update: () => ({
          set: () => ({
            where: async () => {
              disabledIds.push("sub-1");
              return [];
            },
          }),
        }),
      }),
    }));

    const { sendWebPushToUser } = await import("@/lib/notifications/push");

    // Mode fantôme : zéro appel réseau
    const fetchMock = vi.fn(async () => new Response(null, { status: 410 }));
    const ghostRes = await sendWebPushToUser({
      fetchImpl: fetchMock as unknown as typeof fetch,
      isGhostMode: true,
      title: "Secret",
      userId: "user-1",
    });
    expect(ghostRes.sent).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();

    // Fournisseur répond 410 -> souscription désactivée
    const goneRes = await sendWebPushToUser({
      body: "Nouveau message",
      fetchImpl: fetchMock as unknown as typeof fetch,
      link: "/chat/123",
      title: "mAI",
      userId: "user-1",
    });
    expect(goneRes.disabled).toBe(1);
    expect(disabledIds).toEqual(["sub-1"]);

    // Sans VAPID -> no-op propre
    delete process.env.VAPID_PRIVATE_KEY;
    const noConfigRes = await sendWebPushToUser({
      fetchImpl: fetchMock as unknown as typeof fetch,
      title: "mAI",
      userId: "user-1",
    });
    expect(noConfigRes).toEqual({ disabled: 0, failed: 0, sent: 0 });
  });

  it("signe et vérifie le jeton de désinscription digest et retire email/push de VIBE_NOTIFICATION_WITHOUT_TRANSPORT", async () => {
    expect(VIBE_NOTIFICATION_WITHOUT_TRANSPORT).toEqual([]);
    const { createDigestUnsubscribeToken, verifyDigestUnsubscribeToken } =
      await import("@/lib/notifications/digest");
    const token = createDigestUnsubscribeToken("user-42");
    expect(token).toBeTruthy();
    expect(verifyDigestUnsubscribeToken(token!)).toBe("user-42");
    expect(verifyDigestUnsubscribeToken(`${token!}x`)).toBeNull();
  });
});
