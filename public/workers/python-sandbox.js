/* global loadPyodide */
/**
 * Bac à sable Python (Pyodide) exécuté dans un Worker dédié.
 *
 * Pourquoi un Worker : le code non fiable n'a plus accès au DOM, aux cookies,
 * au localStorage ni aux objets de la page. Pyodide est chargé ICI, puis les
 * capacités réseau/communication sont retirées de toute la chaîne de prototypes
 * du Worker et le pont `js` / imports internes sont bloqués au niveau
 * `sys.meta_path` avant la première exécution.
 *
 * Limites assumées : un Worker partage l'origine de la page (une iframe opaque
 * `sandbox="allow-scripts"` bloquerait le chargement même-origine sous
 * `Cross-Origin-Resource-Policy: same-origin`). Le retrait complet des API de
 * la realm (avec sectionnement `Object.setPrototypeOf(self, null)` en filet de
 * sécurité) et le verrou `sys.meta_path` suppriment les vecteurs d'exfiltration ;
 * la durée est bornée par le thread principal qui TERMINE le worker, et la
 * sortie est plafonnée.
 */

const MAX_OUTPUT = 100_000;
const PYODIDE_URL = "https://cdn.jsdelivr.net/pyodide/v0.23.4/full/";
const send = self.postMessage.bind(self);

let pyodide = null;
let runner = null;
let initializing = null;
let lockedDown = false;

function appendOutput(current, chunk) {
  const next = current + String(chunk);
  if (next.length > MAX_OUTPUT) {
    throw new Error("Sortie trop volumineuse (max 100 000 caractères).");
  }
  return next;
}

const IMPORT_GUARD = `
import builtins as _mai_builtins
import importlib as _mai_importlib
import importlib.util as _mai_importlib_util
import sys as _mai_sys

_MAI_BLOCKED_ROOTS = {
    "js", "pyodide", "pyodide_js", "pyodide.http", "_pyodide", "_pyodide_core",
    "pyodide_http", "micropip",
    "urllib", "urllib.request", "urllib3", "http", "http.client",
    "socket", "ssl", "requests", "httpx", "aiohttp", "websockets",
    "ftplib", "smtplib", "poplib", "imaplib", "telnetlib", "xmlrpc", "webbrowser",
    "ctypes", "_ctypes", "subprocess", "multiprocessing",
    "_imp", "_frozen_importlib", "_frozen_importlib_external",
}

def _mai_is_blocked_name(name):
    text = str(name or "")
    root = text.split(".")[0]
    return root in _MAI_BLOCKED_ROOTS or text in _MAI_BLOCKED_ROOTS

class _MaiImportBlocker:
    def find_spec(self, fullname, path=None, target=None):
        if _mai_is_blocked_name(fullname):
            raise ImportError(f"Import interdit dans le bac à sable ({fullname}).")
        return None

_mai_import_blocker = _MaiImportBlocker()

class _MaiProtectedMetaPath(list):
    def clear(self):
        raise PermissionError("Modification de sys.meta_path interdite dans le bac à sable.")
    def pop(self, *args, **kwargs):
        raise PermissionError("Modification de sys.meta_path interdite dans le bac à sable.")
    def remove(self, *args, **kwargs):
        raise PermissionError("Modification de sys.meta_path interdite dans le bac à sable.")
    def __delitem__(self, *args, **kwargs):
        raise PermissionError("Modification de sys.meta_path interdite dans le bac à sable.")
    def __setitem__(self, *args, **kwargs):
        raise PermissionError("Modification de sys.meta_path interdite dans le bac à sable.")
    def insert(self, index, item):
        if index == 0:
            raise PermissionError("Modification de sys.meta_path interdite dans le bac à sable.")
        return super().insert(index, item)

_MAI_ORIGINAL_IMPORT = _mai_builtins.__import__
_MAI_ORIGINAL_IMPORT_MODULE = _mai_importlib.import_module
_MAI_RESOLVE_NAME = _mai_importlib_util.resolve_name
_MAI_ORIGINAL_GCD_IMPORT = getattr(getattr(_mai_importlib, "_bootstrap", None), "_gcd_import", None)

def _mai_guarded_import(name, globals=None, locals=None, fromlist=(), level=0):
    if _mai_is_blocked_name(name):
        raise ImportError("Import interdit dans le bac à sable (réseau/JS/interne).")
    if fromlist:
        for item in fromlist:
            if _mai_is_blocked_name(f"{name}.{item}") or _mai_is_blocked_name(item):
                raise ImportError("Import interdit dans le bac à sable (réseau/JS/interne).")
    return _MAI_ORIGINAL_IMPORT(name, globals, locals, fromlist, level)

def _mai_guarded_import_module(name, package=None):
    resolved = _MAI_RESOLVE_NAME(name, package) if str(name).startswith(".") and package else str(name)
    if _mai_is_blocked_name(resolved):
        raise ImportError("Import interdit dans le bac à sable (réseau/JS/interne).")
    return _MAI_ORIGINAL_IMPORT_MODULE(name, package)

def _mai_guarded_gcd_import(name, package=None, level=0):
    resolved = _MAI_RESOLVE_NAME(name, package) if str(name).startswith(".") and package else str(name)
    if _mai_is_blocked_name(resolved):
        raise ImportError("Import interdit dans le bac à sable (réseau/JS/interne).")
    return _MAI_ORIGINAL_GCD_IMPORT(name, package, level)

_mai_builtins.__import__ = _mai_guarded_import
_mai_importlib.import_module = _mai_guarded_import_module
_mai_importlib.__import__ = _mai_guarded_import
if _MAI_ORIGINAL_GCD_IMPORT is not None:
    _mai_importlib._bootstrap._gcd_import = _mai_guarded_gcd_import

def _mai_enforce_import_guard():
    _mai_builtins.__import__ = _mai_guarded_import
    _mai_importlib.import_module = _mai_guarded_import_module
    _mai_importlib.__import__ = _mai_guarded_import
    if _MAI_ORIGINAL_GCD_IMPORT is not None:
        _mai_importlib._bootstrap._gcd_import = _mai_guarded_gcd_import
    for _mai_name in list(_mai_sys.modules):
        if _mai_is_blocked_name(_mai_name):
            _mai_sys.modules[_mai_name] = None
    for _mai_root in _MAI_BLOCKED_ROOTS:
        _mai_sys.modules[_mai_root] = None
    existing = [f for f in _mai_sys.meta_path if f is not _mai_import_blocker]
    _mai_sys.meta_path = _MaiProtectedMetaPath([_mai_import_blocker] + existing)

_mai_enforce_import_guard()

def _mai_run(code):
    _mai_enforce_import_guard()
    safe_builtins = dict(_mai_builtins.__dict__)
    safe_builtins["__import__"] = _mai_guarded_import
    scope = {"__builtins__": safe_builtins, "__name__": "__mai_sandbox__"}
    exec(compile(code, "<mAI>", "exec"), scope, scope)
    return None

_mai_run
`;

function lockDownWorkerRealm() {
  if (lockedDown) return;
  lockedDown = true;
  // `send` est la seule référence conservée (capturée avant le retrait).
  // Réseau, stockage et communication retirés sur TOUTE la chaîne de prototypes
  // (`self`, `DedicatedWorkerGlobalScope.prototype`, `WorkerGlobalScope.prototype`)
  // comme dans `lib/security/js-sandbox.ts` — sinon `Object.getPrototypeOf(self).fetch`
  // restait fonctionnel. `WebAssembly`, `Function` et `eval` restent disponibles
  // pour le moteur Pyodide (ils exécutent déjà du bytecode Python et n'ont aucun
  // accès au DOM ni aux cookies de la page dans ce worker).
  const capabilities = [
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
    "Image",
    "Audio",
    "postMessage",
    "close",
    "open",
    "document",
    "window",
    "localStorage",
    "sessionStorage",
    "FileReaderSync",
    "performance",
  ];
  const targets = [];
  try {
    let cursor = self;
    while (cursor && cursor !== Object.prototype) {
      targets.push(cursor);
      cursor = Object.getPrototypeOf(cursor);
    }
  } catch {}
  for (const name of capabilities) {
    for (const target of targets) {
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
  // encore joignable via la chaîne de prototypes, on sectionne la chaîne.
  let leaked = false;
  try {
    const proto = Object.getPrototypeOf(self);
    for (const name of capabilities) {
      if (self[name] !== undefined || (proto && proto[name] !== undefined)) {
        leaked = true;
        break;
      }
    }
  } catch {
    leaked = true;
  }
  if (leaked) {
    try {
      Object.setPrototypeOf(self, null);
    } catch {}
  }
}

async function initialize() {
  if (pyodide && runner) return;
  if (initializing) return initializing;
  initializing = (async () => {
    try {
      importScripts(`${PYODIDE_URL}pyodide.js`);
      pyodide = await loadPyodide({ indexURL: PYODIDE_URL });
      // L'installeur d'import doit être posé AVANT le retrait des capacités.
      runner = pyodide.runPython(IMPORT_GUARD);
      lockDownWorkerRealm();
      send({ type: "ready" });
    } catch (error) {
      send({
        message: `Chargement du moteur Python impossible : ${
          error?.message ? error.message : String(error)
        }`,
        type: "error",
      });
      throw error;
    } finally {
      initializing = null;
    }
  })();
  return initializing;
}

async function runPython(code) {
  await initialize();
  if (!pyodide || !runner) {
    throw new Error("Le moteur Python n'est pas disponible.");
  }
  let stdout = "";
  pyodide.setStdout({
    batched: (message) => {
      stdout = appendOutput(stdout, `${message}\n`);
    },
  });
  pyodide.setStderr({
    batched: (message) => {
      stdout = appendOutput(stdout, `${message}\n`);
    },
  });
  runner(code);
  return stdout;
}

self.onmessage = async (event) => {
  const data = event?.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "init") {
    try {
      await initialize();
    } catch {
      // L'erreur a déjà été signalée au thread principal.
    }
    return;
  }
  if (data.type === "run") {
    if (typeof data.code !== "string" || data.code.length > 200_000) {
      send({ message: "Code Python invalide ou trop long.", type: "error" });
      return;
    }
    try {
      const output = await runPython(data.code);
      send({ output: output.slice(0, MAX_OUTPUT), type: "result" });
    } catch (error) {
      send({
        message: error?.message ? error.message : String(error),
        type: "error",
      });
    }
  }
};
