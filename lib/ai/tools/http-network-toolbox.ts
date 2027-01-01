import { tool } from "ai";
import { z } from "zod";

/**
 * Outil IA déterministe réseau & HTTP : parsing/construction d'URL, explication
 * de codes HTTP, calcul de sous-réseau IPv4/CIDR et conversion cURL ↔ fetch.
 * N'effectue AUCUNE requête réseau sortante.
 */

const HTTP_STATUS_MAP: Record<
  number,
  { action: string; description: string; name: string }
> = {
  200: {
    action: "Traitement nominal de la réponse.",
    description: "La requête a réussi.",
    name: "OK",
  },
  201: {
    action: "Lire la ressource créée ou l'en-tête Location.",
    description: "Une nouvelle ressource a été créée avec succès.",
    name: "Created",
  },
  204: {
    action: "Ne pas tenter de parser un corps JSON (réponse vide).",
    description: "Succès sans contenu dans le corps de la réponse.",
    name: "No Content",
  },
  301: {
    action: "Mettre à jour définitivement l'URL cible.",
    description: "Redirection permanente vers une autre URI.",
    name: "Moved Permanently",
  },
  302: {
    action: "Suivre temporairement l'en-tête Location.",
    description: "Redirection temporaire.",
    name: "Found",
  },
  304: {
    action: "Réutiliser la copie en cache locale.",
    description: "La ressource n'a pas changé depuis la dernière validation.",
    name: "Not Modified",
  },
  400: {
    action: "Vérifier les paramètres, schémas JSON et types envoyés.",
    description: "La requête est malformée ou invalide.",
    name: "Bad Request",
  },
  401: {
    action: "Authentifier l'utilisateur ou renouveler le jeton/session.",
    description: "Authentification requise ou jeton invalide/expiré.",
    name: "Unauthorized",
  },
  403: {
    action: "Vérifier les permissions, le forfait ou l'origine CSRF.",
    description: "Accès refusé malgré l'identité connue.",
    name: "Forbidden",
  },
  404: {
    action: "Vérifier le chemin, l'identifiant ou la méthode HTTP.",
    description: "La ressource demandée est introuvable.",
    name: "Not Found",
  },
  409: {
    action: "Résoudre le conflit d'état (unicité, verrou optimiste).",
    description: "Conflit avec l'état actuel de la ressource.",
    name: "Conflict",
  },
  413: {
    action: "Réduire la taille du corps envoyé ou découper le flux.",
    description: "Charge utile trop volumineuse.",
    name: "Payload Too Large",
  },
  422: {
    action: "Corriger les champs rejetés par la validation métier.",
    description: "Entité syntaxiquement correcte mais invalide métier.",
    name: "Unprocessable Entity",
  },
  429: {
    action: "Respecter l'en-tête Retry-After avec repli exponentiel.",
    description: "Trop de requêtes : limite de débit atteinte.",
    name: "Too Many Requests",
  },
  500: {
    action: "Inspecter les journaux serveur et corriger l'erreur interne.",
    description: "Erreur interne inattendue côté serveur.",
    name: "Internal Server Error",
  },
  502: {
    action: "Vérifier la disponibilité du service amont.",
    description: "Mauvaise passerelle : réponse invalide d'un service amont.",
    name: "Bad Gateway",
  },
  503: {
    action: "Réessayer plus tard en respectant Retry-After.",
    description: "Service temporairement indisponible ou en maintenance.",
    name: "Service Unavailable",
  },
  504: {
    action: "Réduire la latence amont ou augmenter le délai d'expiration.",
    description: "Délai dépassé par la passerelle en attendant l'amont.",
    name: "Gateway Timeout",
  },
};

function ipToUint32(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number.parseInt(part, 10);
    if (octet < 0 || octet > 255) return null;
    value = ((value << 8) | octet) >>> 0;
  }
  return value;
}

function uint32ToIp(value: number): string {
  return [
    (value >>> 24) & 255,
    (value >>> 16) & 255,
    (value >>> 8) & 255,
    value & 255,
  ].join(".");
}

function isPrivateIpv4(ipUint: number): boolean {
  const first = (ipUint >>> 24) & 255;
  const second = (ipUint >>> 16) & 255;
  if (first === 10 || first === 127) return true;
  if (first === 172 && second >= 16 && second <= 31) return true;
  if (first === 192 && second === 168) return true;
  if (first === 169 && second === 254) return true;
  return false;
}

function tokenizeShell(command: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;

  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (quote) {
      if (ch === "\\" && quote === '"' && i + 1 < command.length) {
        current += command[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === "\\" && command[i + 1] === "\n") {
      i += 1;
    } else if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = "";
      }
    } else {
      current += ch;
    }
  }
  if (current) tokens.push(current);
  return tokens;
}

function shellEscapeSingle(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export const httpNetworkToolboxSchema = z.object({
  body: z.string().max(20_000).optional().describe("Corps HTTP éventuel."),
  cidr: z
    .string()
    .max(40)
    .optional()
    .describe("Sous-réseau IPv4 CIDR (ex. `192.168.1.0/24`)."),
  curlCommand: z
    .string()
    .max(20_000)
    .optional()
    .describe("Commande cURL à convertir en `fetch`."),
  headers: z
    .record(z.string(), z.string())
    .optional()
    .describe("En-têtes HTTP (pour `fetch_to_curl`)."),
  method: z
    .enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"])
    .optional()
    .describe("Méthode HTTP (pour `fetch_to_curl`)."),
  operation: z
    .enum([
      "parse_url",
      "build_url",
      "explain_status",
      "cidr_info",
      "curl_to_fetch",
      "fetch_to_curl",
    ])
    .describe("Opération réseau/HTTP à exécuter."),
  queryParams: z
    .record(z.string(), z.string())
    .optional()
    .describe("Paramètres de requête à fusionner (pour `build_url`)."),
  statusCode: z
    .number()
    .int()
    .min(100)
    .max(599)
    .optional()
    .describe("Code statut HTTP à expliquer (100-599)."),
  url: z
    .string()
    .max(4096)
    .optional()
    .describe("URL à analyser, construire ou transformer."),
});

export type HttpNetworkToolboxInput = z.infer<typeof httpNetworkToolboxSchema>;

export function runHttpNetworkToolbox(input: HttpNetworkToolboxInput) {
  switch (input.operation) {
    case "parse_url": {
      if (!input.url) {
        return { error: "Le paramètre `url` est requis." };
      }
      try {
        const parsed = new URL(input.url);
        const params: Record<string, string | string[]> = {};
        for (const [k, v] of parsed.searchParams.entries()) {
          const existing = params[k];
          if (existing === undefined) {
            params[k] = v;
          } else if (Array.isArray(existing)) {
            existing.push(v);
          } else {
            params[k] = [existing, v];
          }
        }
        return {
          hash: parsed.hash,
          host: parsed.host,
          hostname: parsed.hostname,
          operation: "parse_url" as const,
          origin: parsed.origin,
          pathname: parsed.pathname,
          port: parsed.port || null,
          protocol: parsed.protocol,
          queryParams: params,
        };
      } catch {
        return { error: "URL invalide : vérifiez le schéma (ex. https://)." };
      }
    }

    case "build_url": {
      if (!input.url) {
        return { error: "Le paramètre `url` est requis." };
      }
      try {
        const parsed = new URL(input.url);
        for (const [k, v] of Object.entries(input.queryParams ?? {})) {
          parsed.searchParams.set(k, v);
        }
        return {
          operation: "build_url" as const,
          url: parsed.toString(),
        };
      } catch {
        return { error: "URL de base invalide." };
      }
    }

    case "explain_status": {
      if (input.statusCode === undefined) {
        return { error: "Le paramètre `statusCode` est requis." };
      }
      const code = input.statusCode;
      const category =
        code < 200
          ? "1xx — Information"
          : code < 300
            ? "2xx — Succès"
            : code < 400
              ? "3xx — Redirection"
              : code < 500
                ? "4xx — Erreur client"
                : "5xx — Erreur serveur";
      const known = HTTP_STATUS_MAP[code];
      return {
        action:
          known?.action ??
          "Consulter la documentation RFC 9110 pour ce statut spécifique.",
        category,
        description:
          known?.description ?? `Code statut HTTP ${code} (${category}).`,
        name: known?.name ?? "Statut HTTP",
        operation: "explain_status" as const,
        statusCode: code,
      };
    }

    case "cidr_info": {
      if (!input.cidr) {
        return {
          error: "Le paramètre `cidr` est requis (ex. 192.168.1.0/24).",
        };
      }
      const [ipPart, prefixPart] = input.cidr.trim().split("/");
      const ipUint = ipToUint32(ipPart ?? "");
      const prefix = Number.parseInt(prefixPart ?? "", 10);
      if (
        ipUint === null ||
        !Number.isInteger(prefix) ||
        prefix < 0 ||
        prefix > 32
      ) {
        return {
          error: "Notation CIDR IPv4 invalide (attendu : a.b.c.d/0..32).",
        };
      }
      const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
      const wildcard = ~mask >>> 0;
      const network = (ipUint & mask) >>> 0;
      const broadcast = (network | wildcard) >>> 0;
      const totalAddresses = 2 ** (32 - prefix);
      const usableHosts =
        prefix === 32 ? 1 : prefix === 31 ? 2 : Math.max(0, totalAddresses - 2);
      const firstHost = prefix >= 31 ? network : (network + 1) >>> 0;
      const lastHost = prefix >= 31 ? broadcast : (broadcast - 1) >>> 0;

      return {
        broadcastAddress: uint32ToIp(broadcast),
        cidr: `${uint32ToIp(network)}/${prefix}`,
        firstUsableHost: uint32ToIp(firstHost),
        isPrivateRange: isPrivateIpv4(network),
        lastUsableHost: uint32ToIp(lastHost),
        networkAddress: uint32ToIp(network),
        operation: "cidr_info" as const,
        prefixLength: prefix,
        subnetMask: uint32ToIp(mask),
        totalAddresses,
        usableHosts,
        wildcardMask: uint32ToIp(wildcard),
      };
    }

    case "curl_to_fetch": {
      if (!input.curlCommand) {
        return { error: "Le paramètre `curlCommand` est requis." };
      }
      const tokens = tokenizeShell(input.curlCommand.trim());
      if (tokens.length === 0) {
        return { error: "Commande cURL vide." };
      }
      let method = "GET";
      let explicitMethod = false;
      let targetUrl = "";
      const headers: Record<string, string> = {};
      let body: string | null = null;

      for (let i = 0; i < tokens.length; i += 1) {
        const tok = tokens[i];
        if (i === 0 && tok === "curl") continue;
        if ((tok === "-X" || tok === "--request") && tokens[i + 1]) {
          method = tokens[i + 1].toUpperCase();
          explicitMethod = true;
          i += 1;
        } else if ((tok === "-H" || tok === "--header") && tokens[i + 1]) {
          const rawHeader = tokens[i + 1];
          const colonIdx = rawHeader.indexOf(":");
          if (colonIdx > 0) {
            headers[rawHeader.slice(0, colonIdx).trim()] = rawHeader
              .slice(colonIdx + 1)
              .trim();
          }
          i += 1;
        } else if (
          (tok === "-d" ||
            tok === "--data" ||
            tok === "--data-raw" ||
            tok === "--data-binary") &&
          tokens[i + 1]
        ) {
          body = tokens[i + 1];
          if (!explicitMethod) method = "POST";
          i += 1;
        } else if (/^https?:\/\//i.test(tok) && !targetUrl) {
          targetUrl = tok;
        }
      }

      if (!targetUrl) {
        return {
          error: "Aucune URL HTTP/HTTPS détectée dans la commande cURL.",
        };
      }

      const initLines: string[] = [`  method: ${JSON.stringify(method)},`];
      if (Object.keys(headers).length > 0) {
        initLines.push(
          `  headers: ${JSON.stringify(headers, null, 2).replace(/\n/g, "\n  ")},`
        );
      }
      if (body !== null) {
        initLines.push(`  body: ${JSON.stringify(body)},`);
      }

      const fetchCode = [
        `const response = await fetch(${JSON.stringify(targetUrl)}, {`,
        ...initLines,
        "});",
        "const data = await response.json();",
      ].join("\n");

      return {
        body,
        fetchCode,
        headers,
        method,
        operation: "curl_to_fetch" as const,
        url: targetUrl,
      };
    }

    case "fetch_to_curl": {
      if (!input.url) {
        return { error: "Le paramètre `url` est requis." };
      }
      let normalizedUrl: string;
      try {
        normalizedUrl = new URL(input.url).toString();
      } catch {
        return { error: "URL invalide." };
      }
      const method = input.method ?? (input.body ? "POST" : "GET");
      const parts = ["curl"];
      if (method !== "GET") {
        parts.push("-X", method);
      }
      for (const [k, v] of Object.entries(input.headers ?? {})) {
        parts.push("-H", shellEscapeSingle(`${k}: ${v}`));
      }
      if (input.body) {
        parts.push("--data-raw", shellEscapeSingle(input.body));
      }
      parts.push(shellEscapeSingle(normalizedUrl));
      return {
        curlCommand: parts.join(" "),
        method,
        operation: "fetch_to_curl" as const,
        url: normalizedUrl,
      };
    }
  }
}

export const httpNetworkToolbox = tool({
  description:
    "Boîte à outils réseau & HTTP déterministe (hors ligne) : analyse/construction d'URL, explication de codes statut HTTP, calcul de sous-réseau IPv4/CIDR et conversion cURL ↔ fetch.",
  execute: async (input) => runHttpNetworkToolbox(input),
  inputSchema: httpNetworkToolboxSchema,
});
