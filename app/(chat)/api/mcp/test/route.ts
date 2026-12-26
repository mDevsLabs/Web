import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { getMaiUser } from "@/lib/auth/session";
import { getMcpServerById, getUserMcpPrefs } from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import {
  checkGlobalKillSwitch,
  testMcpConnection,
  validateMcpConfig,
} from "@/lib/mcp/client";
import { toMcpRuntimePreferences } from "@/lib/mcp/policy";
import { redactMcpError } from "@/lib/mcp/redaction";
import {
  loadMcpSecretDescriptors,
  mergeMcpSecrets,
} from "@/lib/mcp/secrets-config";
import type { McpServerConfig } from "@/lib/mcp/types";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const testMcpSchema = z.object({
  args: z.array(z.string()).optional(),
  authConfig: z
    .object({
      clientId: z.string().optional(),
      clientSecret: z.string().optional(),
      password: z.string().optional(),
      token: z.string().optional(),
      tokenUrl: z.string().optional(),
      username: z.string().optional(),
    })
    .optional(),
  authType: z
    .enum(["none", "bearer", "basic", "oauth2", "custom_headers"])
    .default("none"),
  command: z.string().optional(),
  env: z.record(z.string(), z.string()).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  name: z.string().min(1),
  serverId: z.string().min(1).optional(),
  transport: z.enum(["sse", "http", "stdio", "websocket"]).default("sse"),
  // Bornes identiques à celles de `/api/mcp/route.ts` : cette route déclenchait
  // une requête sortante vers une URL et un jeu d'en-têtes fournis par
  // l'appelant, sans la même validation que le chemin de création.
  url: z.string().max(4096).optional(),
});

export async function POST(request: Request) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) {
    return refused;
  }
  const user = await getMaiUser();
  if (!user) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }

  // Requête sortante déclenchée par l'appelant : la route la plus exposée à
  // l'amplification du dépôt (balayage de ports internes depuis le serveur).
  const limited = await enforceApiRateLimit({
    action: "mcp_test",
    request,
    userId: user.id || user.email,
  });
  if (limited) {
    return limited;
  }

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;
    const parsed = testMcpSchema.parse(json);
    const userId = user.id || user.email;

    const raw = json as Record<string, unknown>;
    let candidateConfig: McpServerConfig;

    if (parsed.serverId) {
      // Un serveur enregistré porte des secrets : toute la configuration de
      // connexion vient de la base. Sinon, l'appelant pourrait faire envoyer
      // ces secrets vers une URL ou un en-tête de son choix.
      const existingServer = await getMcpServerById({
        id: parsed.serverId,
        userId,
      });
      if (!existingServer) {
        return Response.json(
          {
            message: "Serveur MCP introuvable.",
            success: false,
            tools: [],
            toolsCount: 0,
          },
          { status: 404 }
        );
      }
      if (typeof raw.url === "string" && raw.url !== existingServer.url) {
        return Response.json(
          {
            message:
              "L'URL d'un serveur enregistré ne peut pas être remplacée lors d'un test.",
            success: false,
            tools: [],
            toolsCount: 0,
          },
          { status: 400 }
        );
      }
      if (
        (raw.transport !== undefined &&
          raw.transport !== existingServer.transport) ||
        raw.command !== undefined ||
        raw.args !== undefined
      ) {
        return Response.json(
          {
            message:
              "Le transport et la commande d'un serveur enregistré ne sont pas modifiables.",
            success: false,
            tools: [],
            toolsCount: 0,
          },
          { status: 400 }
        );
      }
      const descriptors = await loadMcpSecretDescriptors({
        serverId: parsed.serverId,
        userId,
      });
      const secrets = mergeMcpSecrets({
        args: existingServer.args,
        authConfig: existingServer.authConfig,
        authType: existingServer.authType,
        env: existingServer.env,
        headers: existingServer.headers,
        secrets: descriptors,
      });
      candidateConfig = {
        args: (secrets.args ?? existingServer.args) as string[] | undefined,
        authConfig: secrets.authConfig as McpServerConfig["authConfig"],
        authType: existingServer.authType as McpServerConfig["authType"],
        command: existingServer.command,
        env: secrets.env,
        headers: secrets.headers,
        id: existingServer.id,
        name: existingServer.name,
        transport: existingServer.transport as McpServerConfig["transport"],
        url: existingServer.url,
        userId,
      } as McpServerConfig;
      if (candidateConfig.authType === "oauth2") {
        const { ensureFreshMcpOAuthAccessToken } = await import(
          "@/lib/mcp/oauth"
        );
        const refreshed = await ensureFreshMcpOAuthAccessToken({
          serverId: existingServer.id,
          userId,
        });
        if (!refreshed.ok) {
          return Response.json(
            {
              message: refreshed.error,
              success: false,
              tools: [],
              toolsCount: 0,
            },
            { status: 400 }
          );
        }
        candidateConfig.authConfig = {
          ...(candidateConfig.authConfig ?? {}),
          token: refreshed.accessToken,
        };
      }
    } else {
      // Sans serveur enregistré, aucun secret du coffre n'est chargé : les
      // identifiants doivent être saisis explicitement dans la requête.
      const explicitValues = [
        ...Object.values(parsed.authConfig ?? {}),
        ...Object.values(parsed.headers ?? {}),
        ...Object.values(parsed.env ?? {}),
      ];
      if (
        parsed.authType !== "none" &&
        !explicitValues.some(
          (value) => typeof value === "string" && value.trim()
        )
      ) {
        return Response.json(
          {
            message:
              "Aucun secret enregistré n'est utilisable sans serveur enregistré : saisissez explicitement les identifiants à tester.",
            success: false,
            tools: [],
            toolsCount: 0,
          },
          { status: 400 }
        );
      }
      candidateConfig = {
        args: parsed.args,
        authConfig: parsed.authConfig,
        authType: parsed.authType,
        command: parsed.command,
        env: parsed.env,
        headers: parsed.headers,
        name: parsed.name,
        transport: parsed.transport,
        url: parsed.url,
      } as McpServerConfig;
    }

    // Même validation que le chemin de création : schéma de transport,
    // HTTPS obligatoire, contrôles d'hôte. Sans elle, la route de test
    // acceptait des configurations que la route d'enregistrement refusait.
    validateMcpConfig(candidateConfig as McpServerConfig);
    const prefs = toMcpRuntimePreferences(await getUserMcpPrefs(userId));
    checkGlobalKillSwitch(prefs);
    if (candidateConfig.transport === "stdio") {
      return Response.json(
        {
          message:
            "Le test stdio est réservé à l'administration et n'est pas disponible ici.",
          success: false,
          tools: [],
          toolsCount: 0,
        },
        { status: 403 }
      );
    }

    const result = await testMcpConnection(candidateConfig, prefs);

    return Response.json(result, { status: result.success ? 200 : 400 });
  } catch (err: any) {
    return Response.json(
      {
        message: redactMcpError(err, "Erreur lors du test de connexion"),
        success: false,
        tools: [],
        toolsCount: 0,
      },
      { status: 400 }
    );
  }
}
