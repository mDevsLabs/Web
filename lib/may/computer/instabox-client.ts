import "server-only";

import { randomUUID } from "node:crypto";

/**
 * Client REST typé pour l'API Instabox (`https://api.instabox.sh`).
 *
 * Règles de sécurité et d'architecture strictes :
 * - Ce module est `server-only` : `INSTABOX_API_KEY` ne quitte jamais le serveur.
 * - Scopes utilisés uniquement : `machines:read` et `machines:write`.
 * - Aucune création automatique (`POST /v1/machines`) ni suppression
 *   (`DELETE /v1/machines/{id}`) n'est exposée ici : la VM partagée de 20 Go
 *   est unique et toute recréation est strictement manuelle.
 * - Les appels de cycle de vie (`suspend`, `resume`) envoient systématiquement
 *   un en-tête `Idempotency-Key`. `exec` n'en envoie jamais et utilise soit
 *   `cmd` (bash), soit `argv` (sans shell), jamais les deux.
 */

export const INSTABOX_API_DEFAULT_URL = "https://api.instabox.sh";
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_EXEC_TIMEOUT_MS = 320_000;
const DEFAULT_MAX_RETRIES = 2;

export type InstaboxMachineStatus =
  | "running"
  | "suspended"
  | "stopped"
  | "starting"
  | "stopping"
  | "error"
  | string;

export type InstaboxMachine = {
  createdAt?: string;
  id: string;
  name?: string;
  region?: string;
  status: InstaboxMachineStatus;
};

export type InstaboxOperation = {
  done?: boolean;
  error?: string | { message?: string } | null;
  id: string;
  status?: "pending" | "running" | "succeeded" | "failed" | string;
};

export type InstaboxExecResult = {
  exitCode: number;
  stderr: string;
  stdout: string;
};

export type InstaboxFileEntry = {
  isDir?: boolean;
  mode?: string;
  mtime?: string;
  name: string;
  path?: string;
  size?: number;
};

export class InstaboxClientError extends Error {
  readonly code:
    | "config_missing"
    | "unauthorized"
    | "not_found"
    | "timeout"
    | "network"
    | "api_error";
  readonly status: number | null;

  constructor(params: {
    code: InstaboxClientError["code"];
    message: string;
    status?: number | null;
  }) {
    super(params.message);
    this.name = "InstaboxClientError";
    this.code = params.code;
    this.status = params.status ?? null;
  }
}

export function getInstaboxRestBaseUrl(): string {
  return (
    process.env.INSTABOX_API_URL?.trim().replace(/\/+$/, "") ||
    INSTABOX_API_DEFAULT_URL
  );
}

export function hasInstaboxVmCredentials(): boolean {
  return Boolean(process.env.INSTABOX_API_KEY?.trim());
}

function getInstaboxRestApiKey(): string {
  const key = process.env.INSTABOX_API_KEY?.trim();
  if (!key) {
    throw new InstaboxClientError({
      code: "config_missing",
      message: "L'ordinateur de May est momentanément indisponible.",
    });
  }
  return key;
}

export function getConfiguredInstaboxVmId(): string | null {
  return process.env.INSTABOX_VM_ID?.trim() || null;
}

export function getConfiguredInstaboxVmName(): string {
  return process.env.MAY_COMPUTER_VM_NAME?.trim() || "may";
}

function shouldRetryStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type InstaboxFetchLike = typeof fetch;

export class InstaboxVmClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: InstaboxFetchLike;

  constructor(options?: {
    apiKey?: string;
    baseUrl?: string;
    fetch?: InstaboxFetchLike;
  }) {
    this.apiKey = options?.apiKey?.trim() || getInstaboxRestApiKey();
    this.baseUrl =
      options?.baseUrl?.trim().replace(/\/+$/, "") || getInstaboxRestBaseUrl();
    this.fetchImpl = options?.fetch ?? fetch;
  }

  private async requestRaw(params: {
    body?: BodyInit | null;
    headers?: Record<string, string>;
    idempotencyKey?: string;
    maxRetries?: number;
    method: "GET" | "POST" | "PUT";
    path: string;
    retryable?: boolean;
    signal?: AbortSignal;
    timeoutMs?: number;
  }): Promise<Response> {
    const url = `${this.baseUrl}${params.path}`;
    const maxRetries =
      params.retryable === false
        ? 0
        : (params.maxRetries ?? DEFAULT_MAX_RETRIES);
    const timeoutMs = params.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;

    let lastError: unknown = null;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const signal = params.signal
        ? AbortSignal.any([params.signal, timeoutSignal])
        : timeoutSignal;

      const headers: Record<string, string> = {
        "X-API-Key": this.apiKey,
        ...(params.idempotencyKey
          ? { "Idempotency-Key": params.idempotencyKey }
          : {}),
        ...(params.headers ?? {}),
      };

      try {
        const res = await this.fetchImpl(url, {
          body: params.body ?? undefined,
          cache: "no-store",
          headers,
          method: params.method,
          signal,
        });

        if (res.ok || res.status === 202) {
          return res;
        }

        if (attempt < maxRetries && shouldRetryStatus(res.status)) {
          await sleep(250 * 2 ** attempt);
          continue;
        }

        if (res.status === 401 || res.status === 403) {
          throw new InstaboxClientError({
            code: "unauthorized",
            message: "Authentification Instabox refusée.",
            status: res.status,
          });
        }
        if (res.status === 404) {
          throw new InstaboxClientError({
            code: "not_found",
            message: "Ressource VM Instabox introuvable.",
            status: res.status,
          });
        }

        const errText = await res.text().catch(() => "");
        throw new InstaboxClientError({
          code: "api_error",
          message: `Erreur Instabox HTTP ${res.status}${errText ? `: ${errText.slice(0, 200)}` : ""}`,
          status: res.status,
        });
      } catch (err) {
        if (err instanceof InstaboxClientError) {
          throw err;
        }
        lastError = err;
        const isAbort =
          err instanceof Error &&
          (err.name === "TimeoutError" || err.name === "AbortError");
        if (params.signal?.aborted) {
          throw new InstaboxClientError({
            code: "timeout",
            message: "Requête Instabox annulée.",
          });
        }
        if (attempt < maxRetries && !isAbort) {
          await sleep(250 * 2 ** attempt);
          continue;
        }
        throw new InstaboxClientError({
          code: isAbort ? "timeout" : "network",
          message: isAbort
            ? "Délai dépassé lors de la communication avec la VM."
            : "Erreur réseau lors de la communication avec la VM.",
        });
      }
    }

    throw new InstaboxClientError({
      code: "network",
      message:
        lastError instanceof Error
          ? lastError.message
          : "Erreur Instabox inconnue.",
    });
  }

  private async requestJson<T>(
    params: Parameters<InstaboxVmClient["requestRaw"]>[0]
  ): Promise<T> {
    const res = await this.requestRaw({
      ...params,
      headers: {
        Accept: "application/json",
        ...(params.body ? { "Content-Type": "application/json" } : {}),
        ...(params.headers ?? {}),
      },
    });
    const text = await res.text();
    if (!text.trim()) {
      return {} as T;
    }
    return JSON.parse(text) as T;
  }

  async listMachines(): Promise<InstaboxMachine[]> {
    const data = await this.requestJson<
      | InstaboxMachine[]
      | { machines?: InstaboxMachine[]; data?: InstaboxMachine[] }
    >({
      method: "GET",
      path: "/v1/machines",
      retryable: true,
    });
    if (Array.isArray(data)) return data;
    if (Array.isArray(data.machines)) return data.machines;
    if (Array.isArray(data.data)) return data.data;
    return [];
  }

  async getMachine(machineId: string): Promise<InstaboxMachine> {
    return this.requestJson<InstaboxMachine>({
      method: "GET",
      path: `/v1/machines/${encodeURIComponent(machineId)}`,
      retryable: true,
    });
  }

  async getOperation(operationId: string): Promise<InstaboxOperation> {
    return this.requestJson<InstaboxOperation>({
      method: "GET",
      path: `/v1/operations/${encodeURIComponent(operationId)}`,
      retryable: true,
    });
  }

  async waitForOperation(
    operationId: string,
    timeoutMs = 90_000
  ): Promise<InstaboxOperation> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const op = await this.getOperation(operationId);
      if (
        op.done === true ||
        op.status === "succeeded" ||
        op.status === "completed"
      ) {
        return op;
      }
      if (op.status === "failed" || op.error) {
        const msg =
          typeof op.error === "string"
            ? op.error
            : op.error?.message || "Opération Instabox échouée.";
        throw new InstaboxClientError({
          code: "api_error",
          message: msg,
        });
      }
      await sleep(750);
    }
    throw new InstaboxClientError({
      code: "timeout",
      message: "Délai dépassé en attente d'une opération Instabox.",
    });
  }

  async resumeMachine(
    machineId: string,
    idempotencyKey: string = randomUUID()
  ): Promise<{ operationId?: string }> {
    const data = await this.requestJson<{
      operation?: { id?: string };
      operationId?: string;
    }>({
      idempotencyKey,
      method: "POST",
      path: `/v1/machines/${encodeURIComponent(machineId)}/resume`,
      retryable: true,
    });
    const opId = data.operationId ?? data.operation?.id;
    if (opId) {
      await this.waitForOperation(opId);
    }
    return { operationId: opId };
  }

  async suspendMachine(
    machineId: string,
    idempotencyKey: string = randomUUID()
  ): Promise<{ operationId?: string }> {
    const data = await this.requestJson<{
      operation?: { id?: string };
      operationId?: string;
    }>({
      idempotencyKey,
      method: "POST",
      path: `/v1/machines/${encodeURIComponent(machineId)}/suspend`,
      retryable: true,
    });
    const opId = data.operationId ?? data.operation?.id;
    if (opId) {
      await this.waitForOperation(opId);
    }
    return { operationId: opId };
  }

  /**
   * Exécute une commande sur la VM Instabox (`POST /v1/machines/{id}/exec`).
   * Contrat strict : `cmd` OU `argv`, jamais les deux, et jamais d'`Idempotency-Key`.
   */
  async exec(
    machineId: string,
    input: { cmd: string } | { argv: string[] },
    options?: { signal?: AbortSignal; timeoutMs?: number }
  ): Promise<InstaboxExecResult> {
    if ("cmd" in input && "argv" in input) {
      throw new Error(
        "Instabox exec accepte soit cmd soit argv, jamais les deux."
      );
    }
    const requestedTimeoutMs = options?.timeoutMs ?? DEFAULT_EXEC_TIMEOUT_MS;
    const timeoutSeconds = Math.min(
      600,
      Math.max(1, Math.ceil(requestedTimeoutMs / 1000))
    );
    const payload =
      "cmd" in input
        ? { cmd: input.cmd, timeoutSeconds }
        : { argv: input.argv, timeoutSeconds };
    const data = await this.requestJson<{
      exitCode?: number;
      exit_code?: number;
      stderr?: string;
      stdout?: string;
    }>({
      body: JSON.stringify(payload),
      method: "POST",
      path: `/v1/machines/${encodeURIComponent(machineId)}/exec`,
      retryable: false,
      signal: options?.signal,
      timeoutMs: Math.max(requestedTimeoutMs, timeoutSeconds * 1000 + 5000),
    });
    return {
      exitCode: Number(data.exitCode ?? data.exit_code ?? 0),
      stderr: typeof data.stderr === "string" ? data.stderr : "",
      stdout: typeof data.stdout === "string" ? data.stdout : "",
    };
  }

  async listFiles(
    machineId: string,
    remotePath: string
  ): Promise<InstaboxFileEntry[]> {
    const query = new URLSearchParams({ path: remotePath }).toString();
    const data = await this.requestJson<
      | InstaboxFileEntry[]
      | { entries?: InstaboxFileEntry[]; files?: InstaboxFileEntry[] }
    >({
      method: "GET",
      path: `/v1/machines/${encodeURIComponent(machineId)}/files?${query}`,
      retryable: true,
    });
    if (Array.isArray(data)) return data;
    if (Array.isArray(data.files)) return data.files;
    if (Array.isArray(data.entries)) return data.entries;
    return [];
  }

  async readFileBytes(
    machineId: string,
    remotePath: string
  ): Promise<Uint8Array> {
    const query = new URLSearchParams({ path: remotePath }).toString();
    const res = await this.requestRaw({
      method: "GET",
      path: `/v1/machines/${encodeURIComponent(machineId)}/files/content?${query}`,
      retryable: true,
    });
    const ab = await res.arrayBuffer();
    return new Uint8Array(ab);
  }

  async writeFileBytes(
    machineId: string,
    remotePath: string,
    bytes: Uint8Array
  ): Promise<void> {
    const query = new URLSearchParams({ path: remotePath }).toString();
    await this.requestRaw({
      body: Buffer.from(bytes),
      headers: { "Content-Type": "application/octet-stream" },
      method: "PUT",
      path: `/v1/machines/${encodeURIComponent(machineId)}/files?${query}`,
      retryable: false,
    });
  }
}

export function createInstaboxVmClient(options?: {
  apiKey?: string;
  baseUrl?: string;
  fetch?: InstaboxFetchLike;
}): InstaboxVmClient {
  return new InstaboxVmClient(options);
}

/**
 * Résout l'identifiant technique de la VM unique côté serveur uniquement.
 * Jamais exposé au client ni au modèle.
 */
export async function resolveSharedMayVmId(
  client: InstaboxVmClient = createInstaboxVmClient()
): Promise<string> {
  const explicitId = getConfiguredInstaboxVmId();
  if (explicitId) {
    return explicitId;
  }
  const targetName = getConfiguredInstaboxVmName().toLowerCase();
  const machines = await client.listMachines();
  const match = machines.find(
    (m) => (m.name ?? "").trim().toLowerCase() === targetName
  );
  if (!match) {
    throw new InstaboxClientError({
      code: "not_found",
      message: "VM partagée May introuvable sur Instabox.",
    });
  }
  return match.id;
}
