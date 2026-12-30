"use client";

import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import type { ParsedMcpJsonImport } from "@/components/mcp/mcp-server-modal";
import {
  MCP_APPROVALS,
  MCP_AUTH_TYPES,
  MCP_TRANSPORTS,
  type McpEnvPair,
  type McpTemplateRow,
  pickOption,
} from "@/components/mcp/mcp-types";
import { extractApiErrorMessage } from "@/lib/api/client-error";
import type { McpServerDto } from "@/lib/mcp/dto";

/**
 * État et actions du formulaire de création/édition d'un serveur MCP
 * (ouverture depuis modèle, duplication, import JSON, test et sauvegarde).
 */
export function useMcpServerForm({
  initialCreate,
  mutateServers,
}: {
  initialCreate: boolean;
  mutateServers: () => Promise<unknown>;
}) {
  const [isServerModalOpen, setIsServerModalOpen] = useState(initialCreate);
  const [editingServer, setEditingServer] = useState<McpServerDto | null>(null);
  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formTransport, setFormTransport] = useState<
    "sse" | "http" | "stdio" | "websocket"
  >("http");
  const [formUrl, setFormUrl] = useState("");
  const [formCommand, setFormCommand] = useState("");
  const [formArgs, setFormArgs] = useState("");
  const [formAuthType, setFormAuthType] = useState<
    "none" | "bearer" | "basic" | "oauth2" | "custom_headers"
  >("none");
  const [formToken, setFormToken] = useState("");
  const [formUsername, setFormUsername] = useState("");
  const [formPassword, setFormPassword] = useState("");
  const [formClientId, setFormClientId] = useState("");
  const [formClientSecret, setFormClientSecret] = useState("");
  const [formTokenUrl, setFormTokenUrl] = useState("");
  const [formHeaders, setFormHeaders] = useState("");
  const [formRequireApproval, setFormRequireApproval] = useState<
    "always_allow" | "ask_permission" | "write_only"
  >("write_only");
  const [formTimeoutMs, setFormTimeoutMs] = useState(15_000);
  const [formRateLimit, setFormRateLimit] = useState(60);
  const [formEnvPairs, setFormEnvPairs] = useState<McpEnvPair[]>([]);
  const [removedSecrets, setRemovedSecrets] = useState<
    Array<{ kind: "auth" | "env" | "header"; key: string }>
  >([]);
  const [templateSecretDrafts, setTemplateSecretDrafts] = useState<
    Record<string, string>
  >({});
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    message: string;
    success: boolean;
    toolsCount: number;
  } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const resetSecrets = () => {
    setFormToken("");
    setFormUsername("");
    setFormPassword("");
    setFormClientId("");
    setFormClientSecret("");
    setFormTokenUrl("");
    setFormHeaders("");
    setRemovedSecrets([]);
    setTemplateSecretDrafts({});
  };

  const handleNewServer = (template?: McpTemplateRow | null) => {
    setEditingServer(null);
    setTestResult(null);
    setFormName(template?.name ?? "");
    setFormDescription(template?.description ?? "");
    setFormTransport(pickOption(MCP_TRANSPORTS, template?.transport, "http"));
    setFormUrl(template?.url ?? "");
    setFormCommand(template?.command ?? "");
    setFormArgs(template?.args ?? "");
    setFormAuthType(pickOption(MCP_AUTH_TYPES, template?.authType, "none"));
    resetSecrets();
    setFormRequireApproval(
      pickOption(MCP_APPROVALS, template?.requireApproval, "write_only")
    );
    setFormTimeoutMs(15_000);
    setFormRateLimit(60);
    setFormEnvPairs([]);
    setIsServerModalOpen(true);
  };

  const handleEditServer = (s: McpServerDto) => {
    setEditingServer(s);
    setTestResult(null);
    setFormName(s.name);
    setFormDescription(s.description ?? "");
    setFormTransport(pickOption(MCP_TRANSPORTS, s.transport, "sse"));
    setFormUrl(s.url ?? "");
    setFormCommand(s.command ?? "");
    setFormArgs(Array.isArray(s.args) ? s.args.join(" ") : "");
    setFormAuthType(pickOption(MCP_AUTH_TYPES, s.authType, "none"));
    // Les secrets vivent chiffrés côté serveur : l'édition affiche les clés
    // déjà configurées via `secretKeys` et ne demande que les nouvelles valeurs.
    resetSecrets();
    setFormRequireApproval(
      pickOption(MCP_APPROVALS, s.requireApproval, "write_only")
    );
    setFormTimeoutMs(s.timeoutMs ?? 15_000);
    setFormRateLimit(s.rateLimitPerMin ?? 60);
    setFormEnvPairs(
      (s.secretKeys?.env ?? []).map((key) => ({
        configured: true,
        k: key,
        v: "",
      }))
    );
    setIsServerModalOpen(true);
  };

  const handleDuplicateServer = (s: McpServerDto) => {
    setEditingServer(null);
    setTestResult(null);
    setFormName(`${s.name} (copie)`);
    setFormDescription(s.description ?? "");
    setFormTransport(pickOption(MCP_TRANSPORTS, s.transport, "http"));
    setFormUrl(s.url ?? "");
    setFormCommand(s.command ?? "");
    setFormArgs(Array.isArray(s.args) ? s.args.join(" ") : "");
    setFormAuthType(pickOption(MCP_AUTH_TYPES, s.authType, "none"));
    resetSecrets();
    setFormRequireApproval(
      pickOption(MCP_APPROVALS, s.requireApproval, "write_only")
    );
    setFormTimeoutMs(s.timeoutMs ?? 15_000);
    setFormRateLimit(s.rateLimitPerMin ?? 60);
    setFormEnvPairs([]);
    setIsServerModalOpen(true);
  };

  const handleApplyJsonImport = (imported: ParsedMcpJsonImport) => {
    if (imported.name) setFormName(imported.name);
    if (imported.transport) setFormTransport(imported.transport);
    if (imported.url !== undefined) setFormUrl(imported.url);
    if (imported.command !== undefined) setFormCommand(imported.command);
    if (imported.args !== undefined) setFormArgs(imported.args);
    if (imported.env) setFormEnvPairs(imported.env);
    if (imported.headers) {
      setFormHeaders(imported.headers);
      setFormAuthType("custom_headers");
    }
    toast.success("Configuration JSON importée dans le formulaire.");
  };

  const handleMarkRemoveSecret = (
    kind: "auth" | "env" | "header",
    key: string
  ) => {
    setRemovedSecrets((prev) =>
      prev.some((item) => item.kind === kind && item.key === key)
        ? prev
        : [...prev, { key, kind }]
    );
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    let parsedHeaders: Record<string, string> | undefined;
    if (formHeaders.trim()) {
      try {
        parsedHeaders = JSON.parse(formHeaders);
      } catch {
        toast.error("Format JSON invalide pour les en-têtes");
        setIsTesting(false);
        return;
      }
    }
    const authConfigPayload: Record<string, string> = {};
    if (formToken.trim()) authConfigPayload.token = formToken.trim();
    if (formUsername.trim()) authConfigPayload.username = formUsername.trim();
    if (formPassword.trim()) authConfigPayload.password = formPassword.trim();
    if (formClientId.trim()) authConfigPayload.clientId = formClientId.trim();
    if (formClientSecret.trim()) {
      authConfigPayload.clientSecret = formClientSecret.trim();
    }
    if (formTokenUrl.trim()) authConfigPayload.tokenUrl = formTokenUrl.trim();
    try {
      const res = await fetch("/api/mcp/test", {
        body: JSON.stringify({
          args: formArgs ? formArgs.split(" ").filter(Boolean) : [],
          ...(Object.keys(authConfigPayload).length > 0
            ? { authConfig: authConfigPayload }
            : {}),
          authType: formAuthType,
          command: formCommand,
          ...(parsedHeaders ? { headers: parsedHeaders } : {}),
          name: formName || "Test Server",
          ...(editingServer ? { serverId: editingServer.id } : {}),
          transport: formTransport,
          url: formUrl,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const data = await res.json();
      setTestResult(data);
      if (data.success) {
        toast.success(data.message);
      } else {
        toast.error(data.message);
      }
    } catch (err: unknown) {
      setTestResult({
        message: err instanceof Error ? err.message : "Erreur lors du test",
        success: false,
        toolsCount: 0,
      });
      toast.error("Échec du test de connexion");
    } finally {
      setIsTesting(false);
    }
  };

  const handleSaveServer = async (e: FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) {
      toast.error("Le nom du serveur est obligatoire");
      return;
    }
    if (formTransport !== "stdio" && !formUrl.trim()) {
      toast.error("L'URL du serveur MCP est requise");
      return;
    }
    if (formTransport === "stdio" && !formCommand.trim()) {
      toast.error("La commande stdio est requise");
      return;
    }
    let parsedHeaders: Record<string, string> | undefined;
    if (formHeaders.trim()) {
      try {
        parsedHeaders = JSON.parse(formHeaders);
      } catch {
        toast.error("Format JSON invalide pour les en-têtes");
        return;
      }
    }
    const envObj: Record<string, string> = {};
    for (const p of formEnvPairs) {
      if (p.k.trim() && p.v.trim()) {
        envObj[p.k.trim()] = p.v;
      }
    }
    const authConfigPayload: Record<string, string> = {};
    if (formToken.trim()) authConfigPayload.token = formToken.trim();
    if (formUsername.trim()) authConfigPayload.username = formUsername.trim();
    if (formPassword.trim()) authConfigPayload.password = formPassword.trim();
    if (formClientId.trim()) authConfigPayload.clientId = formClientId.trim();
    if (formClientSecret.trim()) {
      authConfigPayload.clientSecret = formClientSecret.trim();
    }
    if (formTokenUrl.trim()) authConfigPayload.tokenUrl = formTokenUrl.trim();
    setIsSaving(true);
    const payload: Record<string, unknown> = {
      args: formArgs ? formArgs.split(" ").filter(Boolean) : [],
      ...(Object.keys(authConfigPayload).length > 0
        ? { authConfig: authConfigPayload }
        : {}),
      authType: formAuthType,
      command: formCommand,
      description: formDescription,
      ...(Object.keys(envObj).length > 0 ? { env: envObj } : {}),
      ...(parsedHeaders ? { headers: parsedHeaders } : {}),
      name: formName,
      rateLimitPerMin: formRateLimit,
      requireApproval: formRequireApproval,
      timeoutMs: formTimeoutMs,
      transport: formTransport,
      url: formUrl,
      ...(editingServer && removedSecrets.length > 0
        ? { removeSecretKeys: removedSecrets }
        : {}),
    };
    try {
      if (editingServer) {
        const res = await fetch(`/api/mcp/${editingServer.id}`, {
          body: JSON.stringify(payload),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => null);
          throw new Error(
            extractApiErrorMessage(errBody) || "Erreur de modification"
          );
        }
        const nonEmptyTemplateSecrets = Object.fromEntries(
          Object.entries(templateSecretDrafts).filter(
            ([, v]) => typeof v === "string" && v.trim().length > 0
          )
        );
        if (Object.keys(nonEmptyTemplateSecrets).length > 0) {
          const secRes = await fetch(`/api/mcp/${editingServer.id}`, {
            body: JSON.stringify({
              encryptedSecrets: nonEmptyTemplateSecrets,
            }),
            headers: { "Content-Type": "application/json" },
            method: "PATCH",
          });
          if (!secRes.ok) {
            const secBody = await secRes.json().catch(() => null);
            throw new Error(
              extractApiErrorMessage(secBody) ||
                "Erreur lors de l'enregistrement des identifiants"
            );
          }
        }
        toast.success("Serveur MCP mis à jour !");
      } else {
        const res = await fetch("/api/mcp", {
          body: JSON.stringify(payload),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => null);
          throw new Error(
            extractApiErrorMessage(errBody) || "Erreur de création"
          );
        }
        toast.success("Serveur MCP connecté et enregistré !");
      }
      await mutateServers();
      setIsServerModalOpen(false);
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Erreur lors de la sauvegarde"
      );
    } finally {
      setIsSaving(false);
    }
  };

  return {
    editingServer,
    formArgs,
    formAuthType,
    formClientId,
    formClientSecret,
    formCommand,
    formDescription,
    formEnvPairs,
    formHeaders,
    formName,
    formPassword,
    formRateLimit,
    formRequireApproval,
    formTimeoutMs,
    formToken,
    formTokenUrl,
    formTransport,
    formUrl,
    formUsername,
    handleApplyJsonImport,
    handleDuplicateServer,
    handleEditServer,
    handleMarkRemoveSecret,
    handleNewServer,
    handleSaveServer,
    handleTestConnection,
    isSaving,
    isServerModalOpen,
    isTesting,
    removedSecrets,
    setFormArgs,
    setFormAuthType,
    setFormClientId,
    setFormClientSecret,
    setFormCommand,
    setFormDescription,
    setFormEnvPairs,
    setFormHeaders,
    setFormName,
    setFormPassword,
    setFormRateLimit,
    setFormRequireApproval,
    setFormTimeoutMs,
    setFormToken,
    setFormTokenUrl,
    setFormTransport,
    setFormUrl,
    setFormUsername,
    setIsServerModalOpen,
    setTemplateSecretDrafts,
    templateSecretDrafts,
    testResult,
  };
}
