/**
 * Génération du script d'un Worker qui exécute du JavaScript non fiable.
 *
 * Le code utilisateur EST le corps du worker (aucun `eval`/`new Function`).
 * Avant sa première instruction, les capacités réseau, DOM et de communication
 * sont retirées de la realm. Un filtre lexical sur le texte source n'est PAS
 * une barrière : `globalThis["fe"+"tch"]` le contourne. La barrière réelle est
 * le retrait des propriétés de la realm, complété par la terminaison du worker
 * au-delà du délai et le plafond de sortie.
 *
 * Pourquoi la chaîne de prototypes : `fetch`, `importScripts` ou `postMessage`
 * NE SONT PAS des propriétés propres de `self` — elles vivent sur
 * `DedicatedWorkerGlobalScope.prototype` puis `WorkerGlobalScope.prototype`.
 * Les masquer sur `self` seulement laissait `Object.getPrototypeOf(self).fetch`
 * pleinement fonctionnel. La neutralisation parcourt donc toute la chaîne,
 * supprime chaque propriété, puis vérifie qu'aucune n'est encore joignable ;
 * en dernier recours, la chaîne est sectionnée (`setPrototypeOf(self, null)`).
 * Ce sectionnement retire aussi `setTimeout`, assumé : mieux vaut un bac à
 * sable sans minuterie qu'un bac à sable qui exfiltre.
 *
 * Limites assumées : un worker partage l'origine de la page. Ce module ne
 * prétend pas isoler des données déjà présentes dans la même origine ; il
 * retire les API qui permettraient d'y accéder ou d'exfiltrer.
 */

export const JS_SANDBOX_MAX_OUTPUT = 100_000;
export const JS_SANDBOX_MAX_CODE = 200_000;
export const CODE_EXECUTION_MIN_TIMEOUT_MS = 1000;
export const CODE_EXECUTION_MAX_TIMEOUT_MS = 60_000;
export const CODE_EXECUTION_DEFAULT_TIMEOUT_MS = 10_000;

/** Borne le délai maximal d'exécution client entre 1 s et 60 s (défaut 10 s). */
export function clampCodeExecutionTimeoutMs(raw?: unknown): number {
  const num =
    typeof raw === "number" && Number.isFinite(raw)
      ? Math.round(raw)
      : CODE_EXECUTION_DEFAULT_TIMEOUT_MS;
  return Math.min(
    Math.max(num, CODE_EXECUTION_MIN_TIMEOUT_MS),
    CODE_EXECUTION_MAX_TIMEOUT_MS
  );
}

const REMOVED_CAPABILITIES = [
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "importScripts",
  "indexedDB",
  "caches",
  "navigator",
  "Worker",
  "SharedWorker",
  "BroadcastChannel",
  "MessageChannel",
  "Notification",
  "RTCPeerConnection",
  "WebAssembly",
  "Image",
  "Audio",
  "postMessage",
  "close",
  "eval",
  "Function",
  "document",
  "window",
  "localStorage",
  "sessionStorage",
];

export function buildJsWorkerSource(code: string): string {
  return `
"use strict";
const __send = self.postMessage.bind(self);
let __out = "";
const __append = (value) => {
  __out += value;
  if (__out.length > ${JS_SANDBOX_MAX_OUTPUT}) {
    throw new Error("Sortie trop volumineuse.");
  }
};
const __console = {
  log: (...args) => __append(args.map(String).join(" ") + "\\n"),
  info: (...args) => __append(args.map(String).join(" ") + "\\n"),
  warn: (...args) => __append(args.map(String).join(" ") + "\\n"),
  error: (...args) => __append(args.map(String).join(" ") + "\\n"),
};
const __capabilities = ${JSON.stringify(REMOVED_CAPABILITIES)};
const __targets = [];
try {
  let __cursor = self;
  while (__cursor && __cursor !== Object.prototype) {
    __targets.push(__cursor);
    __cursor = Object.getPrototypeOf(__cursor);
  }
} catch {}
for (const name of __capabilities) {
  for (const target of __targets) {
    try {
      delete target[name];
    } catch {}
    try {
      Object.defineProperty(target, name, {
        configurable: false,
        value: undefined,
        writable: false,
      });
    } catch {}
  }
}
// Filet de sécurité : si une propriété non configurable rend une capacité
// encore joignable par la chaîne, on sectionne la chaîne elle-même.
let __leaked = false;
try {
  const __proto = Object.getPrototypeOf(self);
  for (const name of __capabilities) {
    if (self[name] !== undefined || (__proto && __proto[name] !== undefined)) {
      __leaked = true;
      break;
    }
  }
} catch {
  __leaked = true;
}
if (__leaked) {
  try {
    Object.setPrototypeOf(self, null);
  } catch {}
}
try {
  const __value = (function (console) {
    "use strict";
    // Le code utilisateur partage la portée de cette fonction : sans ces
    // declarations, il pourrait appeler __send (postMessage) ou lire/ecrire
    // __out. Les masquer par des constantes locales non initialisees coupe
    // l'acces a la capacite, sans dependre d'un filtrage lexical du source.
    const __send = undefined;
    const __out = undefined;
    const __append = undefined;
${code}
  })(__console);
  if (__value !== undefined && __value !== null) {
    __append(String(__value));
  }
  __send({ ok: true, out: __out.slice(0, ${JS_SANDBOX_MAX_OUTPUT}) });
} catch (err) {
  __send({
    ok: false,
    err: err && err.message ? String(err.message) : String(err),
  });
}
`;
}
