/// <reference lib="webworker" />

/**
 * Web Worker dédié à la synthèse vocale locale via `kokoro-js`
 * (voix française `ff_siwis` par défaut), avec détection WebGPU et repli WASM.
 *
 * Isoler l'inférence ONNX/WebGPU dans un worker évite tout blocage du thread
 * principal et garantit la fluidité de l'orbe et de la détection barge-in.
 */

type TtsInitMessage = {
  type: "init";
  engine: "auto" | "webgpu" | "wasm";
};

type TtsSynthesizeMessage = {
  id: string;
  speed: number;
  text: string;
  turnId: number;
  type: "synthesize";
  voice: string;
};

type TtsCancelMessage = {
  minTurnId?: number;
  type: "cancel";
};

type WorkerRequest = TtsInitMessage | TtsSynthesizeMessage | TtsCancelMessage;

type KokoroInstance = {
  generate: (
    text: string,
    options: { speed?: number; voice?: string }
  ) => Promise<{
    audio: Float32Array;
    sampling_rate: number;
  }>;
};

let ttsModel: KokoroInstance | null = null;
let initPromise: Promise<KokoroInstance> | null = null;
let activeDevice: "webgpu" | "wasm" | null = null;
let minValidTurnId = 0;

function post(message: Record<string, unknown>, transfer?: Transferable[]) {
  if (transfer && transfer.length > 0) {
    (self as DedicatedWorkerGlobalScope).postMessage(message, transfer);
    return;
  }
  (self as DedicatedWorkerGlobalScope).postMessage(message);
}

async function detectDevice(
  preference: "auto" | "webgpu" | "wasm"
): Promise<"webgpu" | "wasm"> {
  if (preference === "wasm") {
    return "wasm";
  }
  try {
    const nav = self.navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown | null> };
    };
    if (nav?.gpu) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) {
        return "webgpu";
      }
    }
  } catch {
    // Repli WASM si WebGPU est indisponible ou refusé.
  }
  return "wasm";
}

async function loadModel(
  preference: "auto" | "webgpu" | "wasm"
): Promise<KokoroInstance> {
  if (ttsModel) {
    return ttsModel;
  }
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    const chosen = await detectDevice(preference);
    post({ device: chosen, status: "loading", type: "status" });

    const { KokoroTTS } = await import("kokoro-js");
    const modelId = "onnx-community/Kokoro-82M-v1.0-ONNX";

    const tryLoad = async (device: "webgpu" | "wasm") => {
      const dtype = device === "webgpu" ? "fp32" : "q8";
      return (await KokoroTTS.from_pretrained(modelId, {
        device,
        dtype,
        progress_callback: (info: { progress?: number; status?: string }) => {
          post({
            device,
            progress:
              typeof info?.progress === "number"
                ? Math.min(100, Math.max(0, Math.round(info.progress)))
                : undefined,
            status: "loading",
            type: "status",
          });
        },
      })) as unknown as KokoroInstance;
    };

    try {
      const loaded = await tryLoad(chosen);
      ttsModel = loaded;
      activeDevice = chosen;
      post({ device: activeDevice, status: "ready", type: "status" });
      return loaded;
    } catch (firstError) {
      if (chosen === "webgpu") {
        // Repli automatique WebGPU -> WASM
        post({ device: "wasm", status: "loading", type: "status" });
        const loaded = await tryLoad("wasm");
        ttsModel = loaded;
        activeDevice = "wasm";
        post({ device: activeDevice, status: "ready", type: "status" });
        return loaded;
      }
      throw firstError;
    }
  })().catch((error) => {
    initPromise = null;
    post({
      error: error instanceof Error ? error.message : String(error),
      status: "error",
      type: "status",
    });
    throw error;
  });

  return initPromise;
}

self.addEventListener("message", (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") {
    return;
  }

  if (msg.type === "cancel") {
    if (typeof msg.minTurnId === "number" && msg.minTurnId > minValidTurnId) {
      minValidTurnId = msg.minTurnId;
    }
    return;
  }

  if (msg.type === "init") {
    void loadModel(msg.engine).catch(() => {
      // L'événement d'erreur a déjà été envoyé au thread principal.
    });
    return;
  }

  if (msg.type === "synthesize") {
    if (msg.turnId < minValidTurnId) {
      post({ cancelled: true, id: msg.id, turnId: msg.turnId, type: "audio" });
      return;
    }

    void (async () => {
      try {
        const model = await loadModel("auto");
        if (msg.turnId < minValidTurnId) {
          post({
            cancelled: true,
            id: msg.id,
            turnId: msg.turnId,
            type: "audio",
          });
          return;
        }
        const generated = await model.generate(msg.text, {
          speed: msg.speed,
          voice: msg.voice || "ff_siwis",
        });
        if (msg.turnId < minValidTurnId) {
          post({
            cancelled: true,
            id: msg.id,
            turnId: msg.turnId,
            type: "audio",
          });
          return;
        }
        const pcm =
          generated.audio instanceof Float32Array
            ? generated.audio
            : new Float32Array(generated.audio);
        post(
          {
            id: msg.id,
            pcm,
            sampleRate: generated.sampling_rate || 24_000,
            text: msg.text,
            turnId: msg.turnId,
            type: "audio",
          },
          [pcm.buffer]
        );
      } catch (error) {
        post({
          error: error instanceof Error ? error.message : String(error),
          id: msg.id,
          turnId: msg.turnId,
          type: "error",
        });
      }
    })();
  }
});
