import "server-only";

import { setMcpServerSecrets, upsertMcpServerSecret } from "@/lib/db/queries";
import {
  extractArgSecrets,
  preserveMaskedArgSecretRefs,
  SECRET_ARG_REF_PATTERN,
  SECRET_ARG_REF_PREFIX,
} from "./arg-secrets";
import {
  encrypt,
  isEncryptionConfigured,
  mcpSecretContext,
} from "./encryption";

export {
  extractArgSecrets,
  preserveMaskedArgSecretRefs,
  SECRET_ARG_REF_PATTERN,
  SECRET_ARG_REF_PREFIX,
};

// Écriture des secrets MCP.
//
// Historique : les routes de création/mise à jour chiffraient bien les secrets
// dans `mcp_server_secret`, MAIS inséraient aussi la charge utile brute
// (`authConfig`, `env`, `headers`) dans la ligne `McpServer` — ces colonnes JSON
// restaient donc en clair en base et repartaient telles quelles dans les
// réponses API. De même, `args` pouvait conserver des drapeaux sensibles
// (`--token=...`) en clair.
//
// Désormais : les valeurs ne sont écrites QUE chiffrées, et les colonnes JSON de
// la ligne sont vidées (`args` ne garde que des références `${secret:arg:<key>}`).
// Si aucune clé de chiffrement n'est configurée, on refuse l'opération.

export type McpSecretKind = "env" | "auth" | "header" | "arg";

const INLINE_SECRET_COLUMNS = ["authConfig", "env", "headers"] as const;

function asStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (
      key === "__proto__" ||
      key === "prototype" ||
      key === "constructor" ||
      !/^[A-Za-z_][A-Za-z0-9_-]{0,127}$/.test(key) ||
      typeof raw !== "string" ||
      !raw ||
      raw.length > 16_384
    ) {
      continue;
    }
    out[key] = raw;
  }
  return out;
}

/** Nombre de valeurs secrètes portées par une charge utile de route. */
export function countInlineSecrets(payload: {
  args?: unknown;
  authConfig?: unknown;
  env?: unknown;
  headers?: unknown;
}): number {
  return (
    Object.keys(asStringRecord(payload.env)).length +
    Object.keys(asStringRecord(payload.headers)).length +
    Object.keys(asStringRecord(payload.authConfig)).length +
    extractArgSecrets(payload.args).values.length
  );
}

/**
 * Retire les colonnes sensibles de la charge utile destinée à la ligne
 * `McpServer`. Les valeurs sont retournées à part, pour chiffrement.
 */
export function splitInlineSecrets<T extends Record<string, unknown>>(
  payload: T
): {
  row: Omit<T, "authConfig" | "env" | "headers"> &
    Partial<Pick<T, "authConfig" | "env" | "headers">>;
  values: Array<{ key: string; kind: McpSecretKind; value: string }>;
} {
  const record = { ...payload } as Record<string, unknown>;
  const values: Array<{ key: string; kind: McpSecretKind; value: string }> = [];

  const sources: Array<{ column: string; kind: McpSecretKind }> = [
    { column: "authConfig", kind: "auth" },
    { column: "env", kind: "env" },
    { column: "headers", kind: "header" },
  ];

  for (const { column, kind } of sources) {
    for (const [key, value] of Object.entries(asStringRecord(record[column]))) {
      values.push({ key, kind, value });
    }
    if (column in record) {
      // Colonne présente dans l'entrée : on la neutralise dans la ligne.
      record[column] = {};
    }
  }

  for (const column of INLINE_SECRET_COLUMNS) {
    if (column in record) {
      record[column] = {};
    }
  }

  if ("args" in record && Array.isArray(record.args)) {
    const extracted = extractArgSecrets(record.args);
    record.args = extracted.args;
    values.push(...extracted.values);
  }

  return {
    row: record as ReturnType<typeof splitInlineSecrets<T>>["row"],
    values,
  };
}

/**
 * Chiffre puis persiste les secrets fournis en ligne. Renvoie le nombre de
 * secrets écrits. Lève `McpEncryptionConfigError` si aucune clé n'est
 * configurée et qu'il y a des valeurs à écrire : mieux vaut refuser que
 * dégrader (les appelants répondent alors une erreur explicite).
 */
export async function persistInlineMcpSecrets(params: {
  args?: unknown;
  authConfig?: unknown;
  env?: unknown;
  headers?: unknown;
  serverId: string;
  userId: string;
  /** Les éditions partielles doivent conserver les autres kinds/keys. */
  preserveExisting?: boolean;
}): Promise<number> {
  const payload = splitInlineSecrets({
    args: params.args,
    authConfig: params.authConfig,
    env: params.env,
    headers: params.headers,
  });
  if (payload.values.length === 0) {
    return 0;
  }
  if (!isEncryptionConfigured()) {
    // Import paresseux : garde l'erreur typée au même endroit que la clé.
    const { McpEncryptionConfigError } = await import("./encryption");
    throw new McpEncryptionConfigError();
  }
  // Chaque valeur est chiffrée avec le contexte de SON serveur et de SON
  // compte : le ciphertext est authentifié contre cette paire (AAD), donc
  // impossible à rejouer sur une autre ligne.
  const context = mcpSecretContext({
    serverId: params.serverId,
    userId: params.userId,
  });
  if (params.preserveExisting) {
    // Upsert champ par champ : une édition partielle ne doit pas supprimer les
    // autres secrets du serveur (le formulaire autorise explicitement un champ
    // vide = conserver). La ligne McpServer reste vide; seules ces valeurs
    // chiffrées sont stockées dans mcp_server_secret.
    for (const entry of payload.values) {
      await upsertMcpServerSecret({
        encryptedValue: encrypt(entry.value, context),
        key: entry.key,
        kind: entry.kind,
        serverId: params.serverId,
        userId: params.userId,
      });
    }
  } else {
    // Création : le remplacement atomique est utile et conserve le contrat
    // historique de l'appelant.
    await setMcpServerSecrets({
      secrets: payload.values.map((entry) => ({
        encryptedValue: encrypt(entry.value, context),
        key: entry.key,
        kind: entry.kind,
      })),
      serverId: params.serverId,
      userId: params.userId,
    });
  }
  return payload.values.length;
}
