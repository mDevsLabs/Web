import { Worker } from "node:worker_threads";
import { describe, expect, it } from "vitest";
import { buildJsWorkerSource } from "@/lib/security/js-sandbox";

/**
 * Exécute le script de bac à sable dans un vrai worker Node, sur un `self`
 * dont la chaîne de prototypes imite celle d'un Worker navigateur : `fetch`
 * et `importScripts` vivent sur un PROTOTYPE, pas sur l'objet global.
 */
function runSandboxed(code: string): Promise<{
  ok?: boolean;
  out?: string;
  err?: string;
}> {
  const shim = `
const { parentPort } = require("node:worker_threads");
const workerGlobalScopePrototype = {
  fetch() { return "leaked"; },
  importScripts() { return "leaked"; },
  postMessage() {},
  close() {},
};
const sandboxSelf = Object.create(workerGlobalScopePrototype);
sandboxSelf.postMessage = (message) => parentPort.postMessage(message);
globalThis.self = sandboxSelf;
`;
  return new Promise((resolve, reject) => {
    const worker = new Worker(shim + buildJsWorkerSource(code), {
      eval: true,
    });
    const timer = setTimeout(() => {
      worker.terminate();
      reject(new Error("timeout du worker de test"));
    }, 5000);
    worker.once("message", (message) => {
      clearTimeout(timer);
      worker.terminate();
      resolve(message as { ok?: boolean; out?: string; err?: string });
    });
    worker.once("error", (error) => {
      clearTimeout(timer);
      worker.terminate();
      reject(error);
    });
  });
}

describe("Bac à sable JS — chaîne de prototypes (M-14)", () => {
  it("ne laisse aucune capacité réseau sur le prototype du worker", async () => {
    const message = await runSandboxed(`
      console.log(
        typeof self.fetch,
        typeof Object.getPrototypeOf(self).fetch,
        typeof Object.getPrototypeOf(self).importScripts
      );
    `);
    expect(message.ok).toBe(true);
    expect(String(message.out).trim()).toBe("undefined undefined undefined");
  });

  it("bloque une tentative de récupération de fetch par réflexion", async () => {
    const message = await runSandboxed(`
      const proto = Object.getPrototypeOf(self);
      console.log(String(proto && proto.fetch));
    `);
    // Soit la propriété est neutralisée (undefined), soit la chaîne est
    // sectionnée et l'accès lève une TypeError contrôlée.
    if (message.ok) {
      expect(String(message.out).trim()).toBe("undefined");
    } else {
      expect(String(message.err)).toMatch(/null|undefined/i);
    }
  });
});
