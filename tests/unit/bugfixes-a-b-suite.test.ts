import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

const mockSafeFetchText = vi.hoisted(() => vi.fn());
const mockRedisState = vi.hoisted(() => ({
  flags: new Map<string, string>(),
  listeners: new Map<string, Set<(msg: string) => void>>(),
}));

vi.mock("@/lib/web/safe-fetch", () => ({
  safeFetchText: mockSafeFetchText,
}));

vi.mock("@/lib/cache/redis-client", () => ({
  getRedisClient: vi.fn(async () => ({
    get: vi.fn(async (key: string) => mockRedisState.flags.get(key) ?? null),
    isReady: true,
    publish: vi.fn(async (channel: string, msg: string) => {
      const set = mockRedisState.listeners.get(channel);
      if (set) {
        for (const cb of set) {
          cb(msg);
        }
      }
      return set?.size ?? 0;
    }),
    set: vi.fn(async (key: string, val: string) => {
      mockRedisState.flags.set(key, val);
      return "OK";
    }),
  })),
  subscribeRedisChannel: vi.fn(
    async (channel: string, handler: (msg: string) => void) => {
      let set = mockRedisState.listeners.get(channel);
      if (!set) {
        set = new Set();
        mockRedisState.listeners.set(channel, set);
      }
      set.add(handler);
      return async () => {
        set?.delete(handler);
      };
    }
  ),
}));

import {
  consumeQuotaToastThreshold,
  resetQuotaToastMemoryForTests,
  resolveQuotaWeekKey,
} from "@/components/chat/input/use-quota-meter";
import { resolveAbortedStreamUsage } from "@/lib/agent/usage";
import { isCompactionSummaryUsable } from "@/lib/chat/compaction";
import {
  registerChatStreamAbort,
  requestChatStreamStop,
  resetChatStopSignalForTests,
} from "@/lib/chat/stop-signal";
import { classifyToolAction, tokenizeToolName } from "@/lib/mcp/classifier";
import { callMcpTool, fetchMcpTools } from "@/lib/mcp/client";

describe("A1 — Signal d'arrêt Chat et comptabilité abort", () => {
  beforeEach(() => {
    resetChatStopSignalForTests();
    mockRedisState.flags.clear();
    mockRedisState.listeners.clear();
  });

  it("interrompt uniquement les flux du même compte démarrés avant la demande d'arrêt", async () => {
    const aliceController = new AbortController();
    const bobController = new AbortController();
    const startedAt = Date.now() - 1000;

    const regAlice = await registerChatStreamAbort({
      chatId: "chat-1",
      controller: aliceController,
      startedAt,
      userId: "alice",
    });
    const regBob = await registerChatStreamAbort({
      chatId: "chat-1",
      controller: bobController,
      startedAt,
      userId: "bob",
    });

    await requestChatStreamStop({ chatId: "chat-1", userId: "alice" });
    expect(aliceController.signal.aborted).toBe(true);
    expect(bobController.signal.aborted).toBe(false);

    // Un nouveau flux démarré APRÈS l'arrêt ne doit pas être annulé par le
    // drapeau résiduel.
    const nextAliceController = new AbortController();
    const regNext = await registerChatStreamAbort({
      chatId: "chat-1",
      controller: nextAliceController,
      startedAt: Date.now() + 50,
      userId: "alice",
    });
    expect(nextAliceController.signal.aborted).toBe(false);

    await regAlice.cleanup();
    await regBob.cleanup();
    await regNext.cleanup();
  });

  it("calcule l'usage partiel sur abort sans double comptage de la réflexion", () => {
    const usage = resolveAbortedStreamUsage({
      estimatedInputTokens: 120,
      partialReasoningTokens: 30,
      partialTextTokens: 50,
      steps: [
        {
          usage: {
            inputTokens: 100,
            outputTokenDetails: { reasoningTokens: 20 },
            outputTokens: 60,
            totalTokens: 160,
          },
        },
      ],
    });
    expect(usage).toEqual({
      inputTokens: 100,
      outputTokens: 140,
      reasoningTokens: 50,
      totalTokens: 240,
    });

    const firstStepAborted = resolveAbortedStreamUsage({
      estimatedInputTokens: 80,
      partialTextTokens: 25,
      steps: [],
    });
    expect(firstStepAborted).toEqual({
      inputTokens: 80,
      outputTokens: 25,
      reasoningTokens: 0,
      totalTokens: 105,
    });

    const zeroAbort = resolveAbortedStreamUsage({
      estimatedInputTokens: 80,
      partialTextTokens: 0,
      steps: [],
    });
    expect(zeroAbort.totalTokens).toBe(0);
  });
});

describe("A4 & A5 — Compteur serveur et alertes toast uniques par semaine", () => {
  beforeEach(() => {
    resetQuotaToastMemoryForTests();
  });

  it("n'émet qu'une alerte à 90 % et une à 100 % par semaine de quota", () => {
    const week1 = resolveQuotaWeekKey("2027-01-04T00:00:00.000Z");
    const week2 = resolveQuotaWeekKey("2027-01-11T00:00:00.000Z");

    expect(
      consumeQuotaToastThreshold({ costPercent: 89, weekKey: week1 })
    ).toBeNull();
    expect(
      consumeQuotaToastThreshold({ costPercent: 90, weekKey: week1 })
    ).toBe(90);
    expect(
      consumeQuotaToastThreshold({ costPercent: 91, weekKey: week1 })
    ).toBeNull();
    expect(
      consumeQuotaToastThreshold({ costPercent: 95, weekKey: week1 })
    ).toBeNull();
    expect(
      consumeQuotaToastThreshold({ costPercent: 99, weekKey: week1 })
    ).toBeNull();
    expect(
      consumeQuotaToastThreshold({ costPercent: 100, weekKey: week1 })
    ).toBe(100);
    expect(
      consumeQuotaToastThreshold({ costPercent: 100, weekKey: week1 })
    ).toBeNull();

    // Nouvelle semaine : les compteurs repartent à zéro.
    expect(
      consumeQuotaToastThreshold({ costPercent: 100, weekKey: week2 })
    ).toBe(100);
    expect(
      consumeQuotaToastThreshold({ costPercent: 95, weekKey: week2 })
    ).toBeNull();
  });

  it("supprime le cumul local et force le rafraîchissement à chaque data-usage", () => {
    const meterSrc = readFileSync(
      path.join(ROOT, "components/chat/input/use-quota-meter.ts"),
      "utf8"
    );
    const handlerSrc = readFileSync(
      path.join(ROOT, "components/chat/data-stream-handler.tsx"),
      "utf8"
    );
    const agentHookSrc = readFileSync(
      path.join(ROOT, "hooks/use-agent-chat.ts"),
      "utf8"
    );

    expect(meterSrc).not.toContain("liveSessionTokens");
    expect(handlerSrc).toContain('delta.type === "data-usage"');
    expect(handlerSrc).toContain("refreshSettingsForce({ coalesce: false })");
    expect(agentHookSrc).toContain('dataPart.type === "data-usage"');
    expect(agentHookSrc).toContain("refreshSettingsForce({ coalesce: false })");
  });
});

describe("A6, A2, B1, B4 & bugs bonus — garde-fous de contrat", () => {
  it("ignore les résumés dirty ou vides", () => {
    expect(isCompactionSummaryUsable(null)).toBe(false);
    expect(
      isCompactionSummaryUsable({ recalcStatus: "dirty", summary: "ok" })
    ).toBe(false);
    expect(
      isCompactionSummaryUsable({ recalcStatus: "clean", summary: "   " })
    ).toBe(false);
    expect(
      isCompactionSummaryUsable({
        recalcStatus: "clean",
        summary: "Résumé valide",
      })
    ).toBe(true);
  });

  it("câble les clés uniques, la révision Agent, le nettoyage des runs, la réservation scheduler et le dirty sur suppression", () => {
    const chatStreamSrc = readFileSync(
      path.join(ROOT, "lib/chat/stream.ts"),
      "utf8"
    );
    const chatStopRouteSrc = readFileSync(
      path.join(ROOT, "app/(chat)/api/chat/[id]/stop/route.ts"),
      "utf8"
    );
    const agentRouteSrc = readFileSync(
      path.join(ROOT, "app/(chat)/api/agent/route.ts"),
      "utf8"
    );
    const agentRuntimeSrc = readFileSync(
      path.join(ROOT, "lib/agent/runtime.ts"),
      "utf8"
    );
    const agentPersistSrc = readFileSync(
      path.join(ROOT, "lib/agent/persist.ts"),
      "utf8"
    );
    const agentQueriesSrc = readFileSync(
      path.join(ROOT, "lib/db/agent-queries.ts"),
      "utf8"
    );
    const schedulerExecSrc = readFileSync(
      path.join(ROOT, "lib/agent/scheduler/execute.ts"),
      "utf8"
    );
    const schedulerEngineSrc = readFileSync(
      path.join(ROOT, "lib/agent/scheduler/engine.ts"),
      "utf8"
    );
    const messagesDbSrc = readFileSync(
      path.join(ROOT, "lib/db/queries/chats/messages.ts"),
      "utf8"
    );

    // A1 + Extra #1 + A2
    expect(chatStreamSrc).toContain("abortSignal: internalController.signal");
    expect(chatStreamSrc).toContain("registerChatStreamAbort");
    expect(chatStreamSrc).toContain("resolveAbortedStreamUsage");
    expect(chatStreamSrc).toContain("usageAttemptId");
    expect(chatStreamSrc).toContain(
      'if (ctx.truncateAfterMessageId && stream.outcomeStatus === "aborted")'
    );
    expect(chatStopRouteSrc).toContain("refuserMutationCrossOrigin");
    expect(chatStopRouteSrc).toContain("requestChatStreamStop");

    // A2 Agent + Extra #2 + Extra #3 + Extra #4 + B1
    expect(agentPersistSrc).toContain(
      'if (params.truncateAfterMessageId && params.outcomeStatus === "aborted")'
    );
    expect(agentRouteSrc).toContain("skipContextCompaction: true");
    expect(agentRouteSrc).toContain(
      "revision: activeRun?.revision ?? undefined"
    );
    expect(agentRouteSrc).toContain(
      "checkpoint: activeRun?.checkpoint?.duration ?? null"
    );
    expect(agentRouteSrc).toContain("releaseAgentRunExecution");
    expect(agentRuntimeSrc).toContain("resolveAbortedStreamUsage");
    expect(agentQueriesSrc).toContain(
      "export async function expireStaleAgentRuns"
    );
    expect(schedulerEngineSrc).toContain("expireStaleAgentRuns({ now })");

    // B4 + Extra #5
    expect(schedulerExecSrc).toContain("reserveWeeklyTokenQuota(");
    expect(schedulerExecSrc).toContain("quotaReservation,");
    expect(schedulerExecSrc).toContain("releaseAgentRunExecution");

    // A6
    expect(messagesDbSrc).toContain('recalcStatus: "dirty"');
  });
});

describe("B5 — Classification MCP par mots entiers sur le nom uniquement", () => {
  it("découpe correctement snake_case, kebab-case et camelCase", () => {
    expect(tokenizeToolName("get_settings")).toEqual(["get", "settings"]);
    expect(tokenizeToolName("setValue")).toEqual(["set", "value"]);
    expect(tokenizeToolName("list_dropdowns")).toEqual(["list", "dropdowns"]);
    expect(tokenizeToolName("HTTPGetAddress")).toEqual([
      "http",
      "get",
      "address",
    ]);
  });

  it("évite les faux positifs et détecte les vraies écritures/suppressions", () => {
    const trustedRead = {
      annotations: { readOnlyHint: true },
      opts: { trustedServer: true },
    };

    for (const tool of [
      "get_settings",
      "list_datasets",
      "get_address",
      "list_posts",
      "list_dropdowns",
    ]) {
      expect(
        classifyToolAction(
          tool,
          "Can delete or update notes",
          trustedRead.annotations,
          trustedRead.opts
        )
      ).toBe("read");
      expect(classifyToolAction(tool, "Can delete or update notes")).toBe(
        "other"
      );
    }

    expect(classifyToolAction("set_value")).toBe("write");
    expect(classifyToolAction("setValue")).toBe("write");
    expect(classifyToolAction("post_message")).toBe("write");
    expect(classifyToolAction("delete_user")).toBe("delete");
    expect(classifyToolAction("dropTable")).toBe("delete");
    expect(classifyToolAction("run_script")).toBe("execute");
  });
});

describe("B2 & B3 — Session MCP commune (HTTP + stdio) et pagination", () => {
  const originalEnv = {
    MCP_STDIO_ALLOWED_COMMANDS: process.env.MCP_STDIO_ALLOWED_COMMANDS,
    MCP_STDIO_ENABLED: process.env.MCP_STDIO_ENABLED,
  };
  let tempDir: string | null = null;

  beforeEach(() => {
    mockSafeFetchText.mockReset();
  });

  afterEach(() => {
    if (originalEnv.MCP_STDIO_ENABLED === undefined) {
      delete process.env.MCP_STDIO_ENABLED;
    } else {
      process.env.MCP_STDIO_ENABLED = originalEnv.MCP_STDIO_ENABLED;
    }
    if (originalEnv.MCP_STDIO_ALLOWED_COMMANDS === undefined) {
      delete process.env.MCP_STDIO_ALLOWED_COMMANDS;
    } else {
      process.env.MCP_STDIO_ALLOWED_COMMANDS =
        originalEnv.MCP_STDIO_ALLOWED_COMMANDS;
    }
    if (tempDir) {
      rmSync(tempDir, { force: true, recursive: true });
      tempDir = null;
    }
  });

  it("HTTP callMcpTool enchaîne initialize -> Mcp-Session-Id -> notifications/initialized -> retry et trie par id en SSE", async () => {
    const calls: Array<{ body: Record<string, unknown>; sessionId?: string }> =
      [];
    let toolAttempts = 0;

    mockSafeFetchText.mockImplementation(
      async (
        _url: string,
        init: { body?: string; headers?: Record<string, string> }
      ) => {
        const rpc = JSON.parse(String(init.body ?? "{}")) as Record<
          string,
          unknown
        >;
        const headers = init.headers ?? {};
        calls.push({ body: rpc, sessionId: headers["Mcp-Session-Id"] });

        if (rpc.method === "tools/call") {
          toolAttempts += 1;
          if (toolAttempts === 1) {
            return {
              error: "HTTP 400",
              errorBody: JSON.stringify({
                error: { code: -32_002, message: "Server not initialized" },
                jsonrpc: "2.0",
              }),
              ok: false,
              status: 400,
            };
          }
          expect(headers["Mcp-Session-Id"]).toBe("sess-abc");
          return {
            ok: true,
            status: 200,
            text: [
              'data: {"jsonrpc":"2.0","method":"notifications/progress","params":{"progress":1}}',
              `data: {"jsonrpc":"2.0","id":"wrong-id","result":{"content":[{"type":"text","text":"WRONG"}]}}`,
              `data: {"jsonrpc":"2.0","id":"${String(rpc.id)}","result":{"content":[{"type":"text","text":"RIGHT"}]}}`,
            ].join("\n\n"),
          };
        }
        if (rpc.method === "initialize") {
          return {
            headers: { "mcp-session-id": "sess-abc" },
            ok: true,
            status: 200,
            text: JSON.stringify({
              id: rpc.id,
              jsonrpc: "2.0",
              result: { protocolVersion: "2024-11-05" },
            }),
          };
        }
        if (rpc.method === "notifications/initialized") {
          expect(headers["Mcp-Session-Id"]).toBe("sess-abc");
          expect(rpc.id).toBeUndefined();
          return { ok: true, status: 202, text: "" };
        }
        throw new Error(`Méthode inattendue: ${String(rpc.method)}`);
      }
    );

    const res = await callMcpTool(
      {
        authType: "none",
        name: "srv-http",
        transport: "http",
        url: "https://mcp.example.test/rpc",
      },
      "get_info",
      { q: "test" },
      { allowStdio: false, globalKillSwitch: false }
    );

    expect(res.content?.[0]).toEqual({ text: "RIGHT", type: "text" });
    expect(calls.map((c) => c.body.method)).toEqual([
      "tools/call",
      "initialize",
      "notifications/initialized",
      "tools/call",
    ]);
  });

  it("HTTP fetchMcpTools suit nextCursor et stoppe sur un curseur répété", async () => {
    const cursors: Array<string | undefined> = [];
    mockSafeFetchText.mockImplementation(
      async (_url: string, init: { body?: string }) => {
        const rpc = JSON.parse(String(init.body ?? "{}")) as {
          id: string;
          params?: { cursor?: string };
        };
        const cursor = rpc.params?.cursor;
        cursors.push(cursor);

        if (!cursor) {
          return {
            ok: true,
            status: 200,
            text: JSON.stringify({
              id: rpc.id,
              jsonrpc: "2.0",
              result: { nextCursor: "c1", tools: [{ name: "tool_1" }] },
            }),
          };
        }
        if (cursor === "c1") {
          return {
            ok: true,
            status: 200,
            text: JSON.stringify({
              id: rpc.id,
              jsonrpc: "2.0",
              result: { nextCursor: "c1", tools: [{ name: "tool_2" }] },
            }),
          };
        }
        throw new Error(`Curseur inattendu: ${cursor}`);
      }
    );

    const tools = await fetchMcpTools(
      {
        authType: "none",
        name: "srv-http",
        transport: "http",
        url: "https://mcp.example.test/rpc",
      },
      { allowStdio: false, globalKillSwitch: false }
    );

    expect(cursors).toEqual([undefined, "c1"]);
    expect(tools.map((t) => t.name)).toEqual(["tool_1", "tool_2"]);
  });

  it("stdio réalise initialize -> notifications/initialized, trie par id sans attendre close et pagine tools/list", async () => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), "mai-mcp-stdio-"));
    const scriptPath = path.join(tempDir, "mock-mcp-server");
    writeFileSync(
      scriptPath,
      `#!/usr/bin/env node
const readline = require("node:readline");
let initialized = false;
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const msg = JSON.parse(line);
  if (msg.method === "initialize") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/log", params: { msg: "hi" } }) + "\\n");
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: "other-id", result: { wrong: true } }) + "\\n");
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2024-11-05" } }) + "\\n");
    return;
  }
  if (msg.method === "notifications/initialized") {
    initialized = true;
    return;
  }
  if (!initialized) {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code: -32002, message: "not initialized" } }) + "\\n");
    return;
  }
  if (msg.method === "tools/list") {
    const cursor = msg.params && msg.params.cursor;
    const result = !cursor
      ? { tools: [{ name: "stdio_1" }], nextCursor: "p2" }
      : { tools: [{ name: "stdio_2" }] };
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }) + "\\n");
  }
});
// Reste volontairement ouvert pour vérifier que la réponse n'attend pas close.
setInterval(() => {}, 10000);
`
    );
    chmodSync(scriptPath, 0o755);

    process.env.MCP_STDIO_ENABLED = "true";
    process.env.MCP_STDIO_ALLOWED_COMMANDS = scriptPath;

    const tools = await fetchMcpTools(
      {
        authType: "none",
        command: scriptPath,
        name: "srv-stdio",
        timeoutMs: 5000,
        transport: "stdio",
      },
      { allowStdio: true, globalKillSwitch: false }
    );

    expect(tools.map((t) => t.name)).toEqual(["stdio_1", "stdio_2"]);
  });
});
