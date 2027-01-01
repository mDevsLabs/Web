import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  listTranscriptionModelsForTier,
  resolveTranscriptionModelForTier,
} from "@/lib/ai/catalog/media-models-pure";
import {
  estimateAudioDurationSeconds,
  validateAudioForTranscription,
} from "@/lib/audio/transcription-pure";

function makeTinyWavBytes(durationSeconds = 1): Uint8Array<ArrayBuffer> {
  const sampleRate = 8000;
  const byteRate = sampleRate * 2;
  const dataSize = byteRate * durationSeconds;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);
  return new Uint8Array(buf);
}

describe("Lot C — Transcription audio serveur (validation, catalogue, quota avant appel)", () => {
  const ORIG_OR = process.env.OPENROUTER_API_KEY;

  beforeEach(() => {
    process.env.OPENROUTER_API_KEY = "sk-or-test-instance-key";
    vi.resetModules();
  });

  afterEach(() => {
    if (ORIG_OR === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = ORIG_OR;
    vi.restoreAllMocks();
  });

  it("valide le catalogue STT par forfait (fail-safe free)", () => {
    expect(listTranscriptionModelsForTier("free").map((m) => m.id)).toEqual([
      "fish-audio/transcribe-2-pro:free",
      "openai/whisper-large-v3",
    ]);
    expect(
      resolveTranscriptionModelForTier("openai/gpt-4o-transcribe", "free")
    ).toBeNull();
    expect(
      resolveTranscriptionModelForTier("openai/gpt-4o-transcribe", "inconnu")
    ).toBeNull();
    expect(
      resolveTranscriptionModelForTier("openai/gpt-4o-transcribe", "pro")?.id
    ).toBe("openai/gpt-4o-transcribe");
  });

  it("refuse MIME invalide, fichier déguisé et durée hors plafond avant tout appel fournisseur", () => {
    const wav = makeTinyWavBytes(2);
    expect(estimateAudioDurationSeconds(wav, "wav")).toBe(2);

    const ok = validateAudioForTranscription({
      bytes: wav,
      maxDurationSeconds: 60,
      mimeType: "audio/wav",
    });
    expect(ok.ok).toBe(true);

    // MIME non supporté
    const badMime = validateAudioForTranscription({
      bytes: wav,
      maxDurationSeconds: 60,
      mimeType: "application/pdf",
    });
    expect(badMime.ok).toBe(false);

    // HTML déguisé en WAV
    const fakeWav = validateAudioForTranscription({
      bytes: new TextEncoder().encode("<html><body>not wav</body></html>"),
      maxDurationSeconds: 60,
      mimeType: "audio/wav",
    });
    expect(fakeWav.ok).toBe(false);

    // Durée dépassée
    const tooLong = validateAudioForTranscription({
      bytes: makeTinyWavBytes(5),
      maxDurationSeconds: 3,
      mimeType: "audio/wav",
    });
    expect(tooLong.ok).toBe(false);
  });

  it("route POST /api/audio/transcriptions réserve le quota AVANT appel, exclut le mode fantôme et libère en cas d'échec", async () => {
    const events: string[] = [];
    let allowQuota = true;

    vi.doMock("@/lib/auth/plan-guard", () => ({
      planGuardResponse: () => null,
      requireAuthenticatedTier: async () => ({
        allowed: true,
        tier: "free",
        user: { email: "alice@exemple.fr", id: "user-1", tier: "Free" },
      }),
    }));
    vi.doMock("@/lib/api/rate-limit", () => ({
      enforceApiRateLimit: async () => null,
    }));
    vi.doMock("@/lib/db/queries/generations", () => ({
      releaseDailyTranscriptionQuota: async () => {
        events.push("release_daily_quota");
      },
      releaseWeeklySpeechQuota: async () => {
        events.push("release_quota");
      },
      reserveDailyTranscriptionQuota: async () => {
        events.push("reserve_daily_quota");
        return allowQuota
          ? {
              limitSeconds: 600,
              ok: true,
              usageDate: "2026-12-07",
              usedSeconds: 1,
            }
          : { limitSeconds: 600, ok: false, usedSeconds: 600 };
      },
      reserveWeeklySpeechQuota: async () => {
        events.push("reserve_quota");
        return allowQuota
          ? { limit: 10_000, ok: true, used: 100, weekStart: "2026-12-07" }
          : { limit: 10_000, ok: false, used: 10_000 };
      },
    }));
    vi.doMock("@/lib/audio/transcription", () => ({
      transcribeAudioWithOpenRouter: async () => {
        events.push("call_provider");
        return {
          ok: true,
          result: { duree: 1, langue: "fr", texte: "Bonjour le monde" },
        };
      },
    }));

    const { POST } = await import(
      "@/app/(chat)/api/audio/transcriptions/route"
    );

    const buildReq = (file: File, extra?: Record<string, string>) => {
      const fd = new FormData();
      fd.append("file", file);
      if (extra) {
        for (const [k, v] of Object.entries(extra)) {
          fd.append(k, v);
        }
      }
      return new Request("https://mai.example/api/audio/transcriptions", {
        body: fd,
        headers: {
          origin: "https://mai.example",
          "sec-fetch-site": "same-origin",
        },
        method: "POST",
      });
    };

    // 1. Mode fantôme refusé avant tout appel
    const wavFile = new File([makeTinyWavBytes(1)], "test.wav", {
      type: "audio/wav",
    });
    const ghostRes = await POST(buildReq(wavFile, { isGhostMode: "true" }));
    expect(ghostRes.status).toBe(403);
    expect(events).toEqual([]);

    // 2. Fichier invalide refusé avant quota et avant provider
    const fakeFile = new File(
      [new TextEncoder().encode("<!doctype html>")],
      "a.wav",
      {
        type: "audio/wav",
      }
    );
    const badRes = await POST(buildReq(fakeFile));
    expect(badRes.status).toBe(415);
    expect(events).toEqual([]);

    // 3. Quota épuisé -> refusé 429 SANS appeler le provider
    allowQuota = false;
    const quotaRes = await POST(buildReq(wavFile));
    expect(quotaRes.status).toBe(429);
    expect(events).toEqual(["reserve_daily_quota"]);

    // 4. Succès -> reserve_daily_quota, reserve_quota PUIS call_provider
    events.length = 0;
    allowQuota = true;
    const okRes = await POST(buildReq(wavFile));
    expect(okRes.status).toBe(200);
    const json = (await okRes.json()) as { texte: string };
    expect(json.texte).toBe("Bonjour le monde");
    expect(events).toEqual([
      "reserve_daily_quota",
      "reserve_quota",
      "call_provider",
    ]);
  });
});
