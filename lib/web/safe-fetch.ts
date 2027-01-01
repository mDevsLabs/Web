import type { IncomingHttpHeaders, IncomingMessage } from "node:http";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import {
  MAX_REDIRECTS,
  resolveRedirectTarget,
  validateAndResolveUrl,
} from "./ssrf";

// Client HTTP unique pour TOUTES les sorties réseau pilotées par du contenu non
// fiable (lecture d'URL, extraction de documents, capture web).
//
// Ce que ce module garantit, et que des `fetch()` dispersés ne garantissaient pas :
//   1. résolution DNS vérifiée puis ÉPINGLÉE (`lookup`) : la connexion part
//      vers l'adresse validée, jamais vers une seconde résolution (rebinding) ;
//   2. redirections suivies MANUELLEMENT, chacune entièrement revalidée
//      (protocole, hôte, adresses) avec une limite stricte de 3 sauts ;
//   3. corps lu en FLUX avec plafond d'octets : un serveur ne peut pas faire
//      allouer 2 Go avant troncature ;
//   4. `Accept-Encoding: identity` : aucune bombe de décompression HTTP ;
//   5. délais bornés (connexion + corps) et type MIME contrôlable ;
//   6. `Authorization` envoyé UNIQUEMENT vers une origine explicitement
//      autorisée (jamais vers une URL arbitraire fournie par un tiers).

export const DEFAULT_MAX_BYTES = 2_000_000;
export const DOCUMENT_MAX_BYTES = 8_000_000;
export const DEFAULT_TIMEOUT_MS = 15_000;

export type SafeFetchFailure = {
  error: string;
  errorBody?: string;
  headers?: Record<string, string>;
  ok: false;
  status?: number;
};

export type SafeFetchSuccess = {
  bytes: number;
  contentType: string;
  finalUrl: string;
  headers?: Record<string, string>;
  ok: true;
  status: number;
  text: string;
  truncated: boolean;
};

export type SafeFetchBufferSuccess = {
  buffer: Buffer;
  bytes: number;
  contentType: string;
  finalUrl: string;
  ok: true;
  status: number;
  truncated: boolean;
};

export type SafeFetchOptions = {
  /**
   * Protocoles autorisés, comparés à l'URL de CHAQUE saut. Par défaut http et
   * https ; un appelant qui exige HTTPS (`["https:"]`) refuse donc aussi une
   * redirection vers `http:`.
   */
  allowedProtocols?: readonly string[];
  /** Délai maximal, connexion et lecture du corps incluses. */
  allowedContentTypes?: Array<string | RegExp>;
  headers?: Record<string, string>;
  /** Si vrai, lit un court corps d'erreur (max 8 Ko) sur réponse non-2xx. */
  includeErrorBody?: boolean;
  maxBytes?: number;
  maxRedirects?: number;
  resolver?: (hostname: string) => Promise<string[]>;
  signal?: AbortSignal;
  timeoutMs?: number;
  method?: "DELETE" | "GET" | "PATCH" | "POST" | "PUT";
  body?: string | Uint8Array;
  /**
   * Origines autorisées à recevoir les en-têtes sensibles (`Authorization` et
   * ceux listés dans `sensitiveHeaders`). Toute autre destination (y compris
   * après une redirection) les voit retirés : un jeton ou une clé API ne peut
   * pas être exfiltré par un `Location:` contrôlé par un tiers.
   */
  tokenOriginAllowlist?: readonly string[];
  /**
   * Noms d'en-têtes porteurs de secrets (comparaison insensible à la casse),
   * par exemple `X-API-Key` d'un serveur MCP ou un en-tête `custom_headers`.
   * Ils ne quittent jamais l'origine autorisée.
   */
  sensitiveHeaders?: readonly string[];
};

/**
 * En-têtes réellement envoyés à un saut donné. `Authorization` et les en-têtes
 * déclarés sensibles sont retirés dès que l'origine n'est pas dans la liste
 * blanche — le contrôle est refait à CHAQUE saut, car une redirection peut
 * changer d'origine.
 */
export function headersForHop(
  headers: Record<string, string>,
  url: string,
  allowlist: readonly string[] | undefined,
  sensitiveHeaders: readonly string[] = []
): Record<string, string> {
  const sensitive = new Set(sensitiveHeaders.map((name) => name.toLowerCase()));
  sensitive.add("authorization");
  const carriesSecret = Object.keys(headers).some((name) =>
    sensitive.has(name.toLowerCase())
  );
  if (!carriesSecret) {
    return headers;
  }
  if (allowlist !== undefined && isTokenOriginAllowed(url, allowlist)) {
    return headers;
  }
  // Aucune liste blanche déclarée ou origine étrangère : aucun secret.
  return withoutSensitiveHeaders(headers, sensitive);
}

function withoutSensitiveHeaders(
  headers: Record<string, string>,
  sensitive: ReadonlySet<string>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (!sensitive.has(name.toLowerCase())) {
      out[name] = value;
    }
  }
  return out;
}

/**
 * Lit un flux en appliquant un plafond d'octets. Au-delà, le flux est détruit
 * et le contenu déjà lu est renvoyé avec `truncated: true` : on ne laisse
 * jamais la réponse entière s'accumuler en mémoire.
 */
function raceAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
  onAbort?: () => void
): Promise<T> {
  if (!signal) {
    return promise;
  }
  if (signal.aborted) {
    onAbort?.();
    const reason = signal.reason;
    return Promise.reject(
      reason instanceof Error
        ? reason
        : new Error("Requête interrompue (délai global dépassé).")
    );
  }
  return new Promise<T>((resolve, reject) => {
    const cleanup = () => {
      signal.removeEventListener("abort", handleAbort);
    };
    const handleAbort = () => {
      cleanup();
      onAbort?.();
      const reason = signal.reason;
      reject(
        reason instanceof Error
          ? reason
          : new Error("Requête interrompue (délai global dépassé).")
      );
    };
    signal.addEventListener("abort", handleAbort, { once: true });
    promise.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (err) => {
        cleanup();
        reject(err);
      }
    );
  });
}

export async function readStreamCapped(
  stream: AsyncIterable<unknown> & { destroy?: (error?: Error) => void },
  maxBytes: number,
  signal?: AbortSignal
): Promise<{ buffer: Buffer; bytes: number; truncated: boolean }> {
  const chunks: Buffer[] = [];
  let total = 0;
  const iterator = stream[Symbol.asyncIterator]();
  const abortDestroy = () => {
    const reason = signal?.reason;
    stream.destroy?.(
      reason instanceof Error
        ? reason
        : new Error("Requête interrompue (délai global dépassé).")
    );
    void iterator.return?.().catch(() => undefined);
  };

  if (signal?.aborted) {
    abortDestroy();
    const reason = signal.reason;
    throw reason instanceof Error
      ? reason
      : new Error("Requête interrompue (délai global dépassé).");
  }

  for (;;) {
    const step = await raceAbort(iterator.next(), signal, abortDestroy);
    if (step.done) {
      break;
    }
    const chunk = step.value;
    const buf = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(chunk as ArrayBufferLike);
    if (total + buf.length > maxBytes) {
      const remaining = Math.max(0, maxBytes - total);
      if (remaining > 0) {
        chunks.push(buf.subarray(0, remaining));
      }
      total = maxBytes;
      stream.destroy?.();
      void iterator.return?.().catch(() => undefined);
      return { buffer: Buffer.concat(chunks), bytes: total, truncated: true };
    }
    chunks.push(buf);
    total += buf.length;
  }
  return { buffer: Buffer.concat(chunks), bytes: total, truncated: false };
}

/**
 * Un jeton interne (session mAI) ne part que vers une origine de confiance
 * explicite. Comparaison stricte sur l'origine (schéma + hôte + port), pas sur
 * un préfixe de chaîne : `https://api.mai.example.evil.com` ne correspond pas
 * à `https://api.mai.example`.
 */
export function isTokenOriginAllowed(
  targetUrl: string,
  allowlist: readonly string[]
): boolean {
  let origin: string;
  try {
    origin = new URL(targetUrl).origin;
  } catch {
    return false;
  }
  return allowlist.some((allowed) => {
    try {
      const parsed = new URL(allowed);
      return parsed.origin === origin;
    } catch {
      return false;
    }
  });
}

/** Liste blanche d'origines applicatives pouvant recevoir un jeton de session mAI. */
export function tokenOriginAllowlist(): string[] {
  const origins = [process.env.APP_URL, process.env.NEXT_PUBLIC_APP_URL].filter(
    (value): value is string => Boolean(value?.trim())
  );
  return origins;
}

type SingleResponse = {
  headers: IncomingHttpHeaders;
  status: number;
  stream: IncomingMessage;
};

/**
 * Lookup épinglé, exporté pour être testé sans réseau.
 *
 * Node appelle ce lookup avec `{ all: true }` (Happy Eyeballs /
 * `autoSelectFamily`) et attend alors un TABLEAU de `{ address, family }`.
 * Renvoyer une chaîne dans ce mode — ce que faisait la version précédente —
 * fait échouer la connexion avec « Invalid IP address: undefined », avant
 * même le premier octet. C'était le cas de TOUS les appels `safeFetch*` :
 * proxy d'images, lecture d'URL, documents, imports, MCP distant.
 */
export function pinnedLookup(addresses: string[]) {
  // La résolution est déjà faite et validée : on épingle l'adresse pour que
  // la pile réseau ne relance JAMAIS une résolution concurrente.
  return (
    _hostname: string,
    options: { all?: boolean } | undefined,
    callback: (
      error: Error | null,
      address?: string | Array<{ address: string; family: number }>,
      family?: number
    ) => void
  ) => {
    const records = addresses.map((address) => ({
      address,
      family: address.includes(":") ? 6 : 4,
    }));
    const first = records[0];
    if (!first) {
      callback(new Error("Aucune adresse validée pour cet hôte."));
      return;
    }
    if (options?.all) {
      callback(null, records);
      return;
    }
    callback(null, first.address, first.family);
  };
}

function requestOnce(params: {
  addresses: string[];
  body?: string | Uint8Array;
  headers: Record<string, string>;
  method?: "DELETE" | "GET" | "PATCH" | "POST" | "PUT";
  signal?: AbortSignal;
  timeoutMs: number;
  url: URL;
}): Promise<SingleResponse> {
  return new Promise((resolve, reject) => {
    const isHttps = params.url.protocol === "https:";
    let settled = false;
    const finishResolve = (val: SingleResponse) => {
      if (settled) return;
      settled = true;
      params.signal?.removeEventListener("abort", onAbort);
      resolve(val);
    };
    const finishReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      params.signal?.removeEventListener("abort", onAbort);
      reject(err);
    };

    const request = (isHttps ? httpsRequest : httpRequest)(
      {
        headers: params.headers,
        host: params.url.hostname,
        lookup: pinnedLookup(params.addresses) as never,
        method: params.method ?? "GET",
        path: `${params.url.pathname}${params.url.search}`,
        port: params.url.port ? Number(params.url.port) : isHttps ? 443 : 80,
        signal: params.signal,
      },
      (response) => {
        finishResolve({
          headers: response.headers,
          status: response.statusCode ?? 0,
          stream: response,
        });
      }
    );

    const onAbort = () => {
      const reason = params.signal?.reason;
      const err =
        reason instanceof Error
          ? reason
          : new Error(`Délai global dépassé (${params.timeoutMs} ms).`);
      request.destroy(err);
      finishReject(err);
    };

    if (params.signal?.aborted) {
      onAbort();
      return;
    }
    params.signal?.addEventListener("abort", onAbort, { once: true });

    request.setTimeout(params.timeoutMs, () => {
      request.destroy(new Error(`Délai dépassé (${params.timeoutMs} ms).`));
    });
    request.on("error", finishReject);
    request.end(params.body);
  });
}

/**
 * Extrait uniquement le type MIME normalisé (`type/subtype`), sans paramètres
 * (`; charset=…`, `; x=image/png`) afin qu'un serveur ne puisse jamais tromper
 * le filtre en glissant un type autorisé dans un paramètre.
 */
export function parseMimeType(contentType: string): string {
  const semi = contentType.indexOf(";");
  const raw = semi >= 0 ? contentType.slice(0, semi) : contentType;
  return raw.trim().toLowerCase();
}

export function contentTypeAllowed(
  contentType: string,
  allowed?: Array<string | RegExp>
): boolean {
  if (!allowed || allowed.length === 0) {
    return true;
  }
  const mime = parseMimeType(contentType);
  if (!mime) {
    return false;
  }
  return allowed.some((rule) => {
    if (typeof rule === "string") {
      const normalized = rule.trim().toLowerCase();
      if (!normalized) {
        return false;
      }
      if (normalized.endsWith("/")) {
        return mime.startsWith(normalized);
      }
      return mime === normalized;
    }
    return rule.test(mime);
  });
}

type RawResult =
  | { failure: SafeFetchFailure }
  | {
      response: SafeFetchSuccess & { rawBuffer?: undefined };
      buffer: Buffer;
    };

async function fetchCapped(
  target: string,
  options: SafeFetchOptions
): Promise<RawResult> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS;
  const headers: Record<string, string> = {
    Accept: "*/*",
    // Aucune décompression transparente : borne la mémoire allouée par un
    // serveur hostile (bombe gzip).
    "Accept-Encoding": "identity",
    ...options.headers,
  };

  const globalController = new AbortController();
  const globalTimer = setTimeout(() => {
    globalController.abort(
      new Error(`Délai global dépassé (${timeoutMs} ms).`)
    );
  }, timeoutMs);
  const effectiveSignal = options.signal
    ? AbortSignal.any([options.signal, globalController.signal])
    : globalController.signal;

  let currentUrl = target;
  let originInitial: string | null = null;
  try {
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const resolved = await validateAndResolveUrl(currentUrl, {
        resolver: options.resolver,
      });
      if (resolved.error !== undefined) {
        return { failure: { error: resolved.error, ok: false } };
      }
      const { addresses, url } = resolved.host;

      // La résolution DNS de `validateAndResolveUrl` autorise http et https ;
      // un appelant peut resserrer ce périmètre (photo de profil : HTTPS seul).
      if (
        options.allowedProtocols !== undefined &&
        !options.allowedProtocols.includes(url.protocol)
      ) {
        return {
          failure: {
            error: `Protocole non autorisé (${url.protocol}).`,
            ok: false,
          },
        };
      }

      // Un corps POST ne suit JAMAIS une redirection vers une autre origine :
      // rejouer la requête transmettrait le contenu (jetons MCP inclus) au
      // serveur de destination choisi par un `Location:` tiers. Les en-têtes
      // sensibles sont, eux, déjà retirés par `headersForHop`.
      if (
        hop > 0 &&
        (options.method ?? "GET") !== "GET" &&
        options.body !== undefined
      ) {
        if (originInitial !== null && originInitial !== url.origin) {
          return {
            failure: {
              error:
                "Redirection interorigine avec un corps de requête refusée.",
              ok: false,
              status: 302,
            },
          };
        }
      }
      originInitial ??= url.origin;

      let response: SingleResponse;
      try {
        response = await requestOnce({
          addresses,
          body: options.body,
          // Le jeton n'est envoyé que si l'origine de CE saut est autorisée.
          headers: headersForHop(
            headers,
            url.toString(),
            options.tokenOriginAllowlist,
            options.sensitiveHeaders
          ),
          method: options.method,
          signal: effectiveSignal,
          timeoutMs,
          url,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "inconnue";
        return {
          failure: { error: `Requête impossible : ${message}.`, ok: false },
        };
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.location;
        response.stream.destroy?.();
        if (!location) {
          return {
            failure: {
              error: "Redirection sans destination fournie.",
              ok: false,
              status: response.status,
            },
          };
        }
        const next = resolveRedirectTarget(location, url.toString());
        if (!next) {
          return {
            failure: {
              error: "Redirection vers un protocole non autorisé.",
              ok: false,
              status: response.status,
            },
          };
        }
        if (hop === maxRedirects) {
          return {
            failure: {
              error: `Trop de redirections (max ${maxRedirects}).`,
              ok: false,
              status: response.status,
            },
          };
        }
        currentUrl = next.toString();
        continue; // Chaque saut est revalidé : c'est tout l'intérêt.
      }

      if (response.status < 200 || response.status >= 300) {
        const responseHeaders: Record<string, string> = {};
        for (const [key, value] of Object.entries(response.headers)) {
          if (typeof value === "string") {
            responseHeaders[key.toLowerCase()] = value;
          } else if (Array.isArray(value) && value.length > 0) {
            responseHeaders[key.toLowerCase()] = value.join(", ");
          }
        }
        let errorBody: string | undefined;
        if (options.includeErrorBody) {
          try {
            const body = await readStreamCapped(
              response.stream,
              Math.min(maxBytes, 8192),
              effectiveSignal
            );
            errorBody = body.buffer.toString("utf8");
          } catch {
            // Le statut HTTP reste exploitable même si le corps échoue.
          }
        }
        response.stream.destroy?.();
        return {
          failure: {
            error: `HTTP ${response.status}`,
            ...(errorBody === undefined ? {} : { errorBody }),
            headers: responseHeaders,
            ok: false,
            status: response.status,
          },
        };
      }

      const contentType = String(response.headers["content-type"] ?? "");
      if (!contentTypeAllowed(contentType, options.allowedContentTypes)) {
        response.stream.destroy?.();
        return {
          failure: {
            error: `Type de contenu refusé (${contentType || "inconnu"}).`,
            ok: false,
            status: response.status,
          },
        };
      }

      let body: { buffer: Buffer; bytes: number; truncated: boolean };
      try {
        body = await readStreamCapped(
          response.stream,
          maxBytes,
          effectiveSignal
        );
      } catch (error) {
        response.stream.destroy?.();
        const message = error instanceof Error ? error.message : "inconnue";
        return {
          failure: { error: `Requête interrompue : ${message}.`, ok: false },
        };
      }

      const responseHeaders: Record<string, string> = {};
      for (const [key, value] of Object.entries(response.headers)) {
        if (typeof value === "string") {
          responseHeaders[key.toLowerCase()] = value;
        } else if (Array.isArray(value) && value.length > 0) {
          responseHeaders[key.toLowerCase()] = value.join(", ");
        }
      }
      const success: SafeFetchSuccess = {
        bytes: body.bytes,
        contentType,
        finalUrl: url.toString(),
        headers: responseHeaders,
        ok: true,
        status: response.status,
        text: body.buffer.toString("utf8"),
        truncated: body.truncated,
      };
      return { buffer: body.buffer, response: success };
    }

    return {
      failure: {
        error: `Trop de redirections (max ${maxRedirects}).`,
        ok: false,
      },
    };
  } finally {
    clearTimeout(globalTimer);
  }
}

/** Télécharge un corps borné et le renvoie en texte UTF-8. */
export async function safeFetchText(
  url: string,
  options: SafeFetchOptions = {}
): Promise<SafeFetchSuccess | SafeFetchFailure> {
  const result = await fetchCapped(url, options);
  if ("failure" in result) {
    return result.failure;
  }
  return result.response;
}

/** Télécharge un corps borné et le renvoie en octets (PDF, DOCX, images). */
export async function safeFetchBuffer(
  url: string,
  options: SafeFetchOptions = {}
): Promise<SafeFetchBufferSuccess | SafeFetchFailure> {
  const result = await fetchCapped(url, options);
  if ("failure" in result) {
    return result.failure;
  }
  const { text: _text, ...rest } = result.response;
  return { ...rest, buffer: result.buffer };
}
