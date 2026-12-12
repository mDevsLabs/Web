import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(relative: string): string {
  return fs.readFileSync(path.join(process.cwd(), relative), "utf8");
}

describe("Exécution de code — frontières d'exécution", () => {
  it("le JavaScript n'utilise plus eval/new Function dans la page", () => {
    const source = read("components/chat/code-execution.tsx");
    // Le Worker EST le script utilisateur : aucune compilation dynamique dans
    // la realm de la page, aucun filtre lexical présenté comme une sandbox.
    expect(source).not.toMatch(/new Function\s*\(/);
    expect(source).not.toContain("BLOCKED_JS_PATTERNS");
    expect(source).toContain("buildJsWorkerSource");
  });

  it("Pyodide est chargé DANS un worker dédié, plus dans la page", () => {
    const component = read("components/chat/code-execution.tsx");
    expect(component).toContain('new Worker("/workers/python-sandbox.js")');
    expect(component).not.toContain("window.pyodide");
    const layout = read("app/(chat)/layout.tsx");
    expect(layout).not.toContain("pyodide");
  });

  it("le worker Python retire le réseau et bloque les imports dangereux", () => {
    const worker = read("public/workers/python-sandbox.js");
    expect(worker).toContain("lockDownWorkerRealm");
    expect(worker).toContain('"fetch"');
    expect(worker).toContain('"XMLHttpRequest"');
    expect(worker).toContain('"WebSocket"');
    expect(worker).toContain("_mai_guarded_import");
    expect(worker).toContain('"pyodide.http"');
    expect(worker).toContain("pyodide.setStdout");
    // Aucun accès direct au DOM de la page depuis le worker.
    expect(worker).not.toContain("window.");
    expect(worker).not.toContain("document.");
  });
});

const LOCKDOWN_FN_RE = /function lockDownWorkerRealm\(\) \{[\s\S]*?\n\}/;

describe("S-17 — durcissement prototype Worker et garde d'import Python", () => {
  it("lockDownWorkerRealm neutralise fetch/WebSocket/postMessage sur toute la chaîne de prototypes", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const vm = await import("node:vm");

    const workerSrc = fs.readFileSync(
      path.join(process.cwd(), "public/workers/python-sandbox.js"),
      "utf8"
    );
    const fnMatch = workerSrc.match(LOCKDOWN_FN_RE);
    expect(fnMatch).not.toBeNull();

    const workerGlobalProto: Record<string, unknown> = {
      EventSource: () => "PROTO_ES",
      XMLHttpRequest: () => "PROTO_XHR",
      fetch: () => "PROTO_FETCH_LEAK",
      navigator: { sendBeacon: () => true },
      postMessage: () => "PROTO_POSTMESSAGE_LEAK",
      WebSocket: () => "PROTO_WS",
    };
    const dedicatedProto = Object.create(workerGlobalProto);
    const fakeSelf = Object.create(dedicatedProto) as Record<string, unknown>;
    fakeSelf.self = fakeSelf;
    fakeSelf.globalThis = fakeSelf;
    fakeSelf.Object = Object;
    fakeSelf.console = { warn: () => {} };
    fakeSelf.fetch = () => "OWN_FETCH";
    fakeSelf.postMessage = () => "OWN_POSTMESSAGE";

    const scriptSource = `
      let lockedDown = false;
      const workerPostMessage =
        typeof self.postMessage === "function" ? self.postMessage.bind(self) : null;
      ${fnMatch?.[0] ?? ""}
      lockDownWorkerRealm();
      self.__capturedPostMessage = workerPostMessage;
    `;

    const context = vm.createContext({
      Object,
      console,
      globalThis: fakeSelf,
      self: fakeSelf,
    });
    vm.runInContext(scriptSource, context);

    expect(fakeSelf.fetch).toBeUndefined();
    expect(fakeSelf.XMLHttpRequest).toBeUndefined();
    expect(fakeSelf.WebSocket).toBeUndefined();
    expect(fakeSelf.EventSource).toBeUndefined();
    expect(fakeSelf.postMessage).toBeUndefined();
    expect(workerGlobalProto.fetch).toBeUndefined();
    expect(Object.getPrototypeOf(fakeSelf)?.fetch).toBeUndefined();
    expect(typeof fakeSelf.__capturedPostMessage).toBe("function");
    expect((fakeSelf.__capturedPostMessage as () => string)()).toBe(
      "OWN_POSTMESSAGE"
    );

    // Même si une propriété sur un prototype parent est non configurable, le filet
    // sectionne la chaîne de prototypes via Object.setPrototypeOf(self, null).
    const unconfigurableProto: Record<string, unknown> = {};
    Object.defineProperty(unconfigurableProto, "fetch", {
      configurable: false,
      value: () => "NON_CONFIGURABLE_FETCH",
      writable: false,
    });
    const hardenedSelf = Object.create(unconfigurableProto) as Record<
      string,
      unknown
    >;
    hardenedSelf.self = hardenedSelf;
    hardenedSelf.globalThis = hardenedSelf;
    hardenedSelf.Object = Object;
    hardenedSelf.console = { warn: () => {} };
    vm.runInContext(
      scriptSource,
      vm.createContext({
        Object,
        console,
        globalThis: hardenedSelf,
        self: hardenedSelf,
      })
    );
    expect(hardenedSelf.fetch).toBeUndefined();
    expect(Object.getPrototypeOf(hardenedSelf)).toBeNull();
  });

  it("bloque sys.meta_path, importlib.import_module('js') et _pyodide* dans IMPORT_GUARD", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const workerSrc = fs.readFileSync(
      path.join(process.cwd(), "public/workers/python-sandbox.js"),
      "utf8"
    );
    expect(workerSrc).toContain("class _MaiImportBlocker");
    expect(workerSrc).toContain("class _MaiProtectedMetaPath");
    expect(workerSrc).toContain("sys.meta_path");
    expect(workerSrc).toContain('"_pyodide"');
    expect(workerSrc).toContain('"_pyodide_core"');
    expect(workerSrc).toContain('"_imp"');
    expect(workerSrc).toContain('"_frozen_importlib"');
    expect(workerSrc).toContain('"js"');
    expect(workerSrc).toContain('"pyodide"');
    expect(workerSrc).toContain("importlib.import_module");
    expect(workerSrc).toContain("_gcd_import");
    expect(workerSrc).toContain("_mai_sys.modules[_mai_root] = None");
  });
});
