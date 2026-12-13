import "server-only";

import {
  getMcpServerById,
  getUserMcpPrefs,
  updateMcpServer,
  upsertMcpServerSecret,
} from "@/lib/db/queries";
import { getMcpTemplate } from "@/lib/mcp-templates/catalog";
import {
  encrypt,
  isEncryptionConfigured,
  mcpSecretContext,
} from "./encryption";
import { assertMcpRuntimeEnabled, toMcpRuntimePreferences } from "./policy";
import { isSecretConfigured, loadMcpSecretDescriptors } from "./secrets-config";

export type PersistTemplateSecretsResult =
  | {
      ok: true;
      autoEnabled: boolean;
      count: number;
    }
  | {
      ok: false;
      code: "invalid_request" | "not_found" | "service_unavailable";
      message: string;
    };

/**
 * Chiffre et enregistre les credentials d'un serveur MCP (et l'active
 * automatiquement si tous ses champs requis sont désormais renseignés et que la
 * politique d'exécution l'autorise). Partagé entre `/api/mcp/[id]` et `/api/code/mcp-templates`.
 */
export async function persistTemplateServerSecrets(params: {
  secrets: Record<string, unknown>;
  serverId: string;
  userId: string;
}): Promise<PersistTemplateSecretsResult> {
  const { serverId, userId } = params;
  const current = await getMcpServerById({ id: serverId, userId });
  if (!current) {
    return {
      code: "not_found",
      message: "Serveur MCP introuvable.",
      ok: false,
    };
  }

  const entries = Object.entries(params.secrets).filter(
    ([, value]) => typeof value === "string" && value.trim().length > 0
  ) as [string, string][];

  if (entries.length > 0 && !isEncryptionConfigured()) {
    return {
      code: "service_unavailable",
      message:
        "Chiffrement des secrets MCP non configuré sur ce serveur (MCP_ENCRYPTION_KEY absente).",
      ok: false,
    };
  }

  const template = current.templateId
    ? getMcpTemplate(current.templateId)
    : undefined;
  const secretContext = mcpSecretContext({ serverId, userId });

  for (const [key, value] of entries) {
    if (!/^[A-Za-z_][A-Za-z0-9_-]{0,127}$/.test(key) || value.length > 16_384) {
      return {
        code: "invalid_request",
        message: "Champ de secret MCP invalide.",
        ok: false,
      };
    }
    const declared = template?.credentials.find(
      (credential) => credential.key === key
    );
    if (template && !declared) {
      return {
        code: "invalid_request",
        message: "Champ de secret non déclaré par ce modèle.",
        ok: false,
      };
    }
    await upsertMcpServerSecret({
      encryptedValue: encrypt(value.trim(), secretContext),
      key,
      kind: declared?.kind ?? "env",
      serverId,
      userId,
    });
  }

  let autoEnabled = false;
  if (!current.isEnabled && template) {
    const descriptors = await loadMcpSecretDescriptors({ serverId, userId });
    const nowConfigured = template.credentials
      .filter((credential) => credential.required)
      .every((credential) => isSecretConfigured(descriptors, credential.key));
    let activationAllowed = true;
    try {
      const prefs = toMcpRuntimePreferences(await getUserMcpPrefs(userId));
      assertMcpRuntimeEnabled(
        {
          args: current.args as string[] | undefined,
          command: current.command,
          env: current.env as Record<string, string> | undefined,
          isEnabled: true,
          transport: current.transport as any,
        },
        prefs
      );
    } catch {
      activationAllowed = false;
    }
    if (nowConfigured && activationAllowed) {
      await updateMcpServer({
        data: { isEnabled: true },
        id: serverId,
        userId,
      });
      autoEnabled = true;
    }
  }

  return {
    autoEnabled,
    count: entries.length,
    ok: true,
  };
}
