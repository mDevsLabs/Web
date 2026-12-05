import * as fs from "node:fs";
import * as path from "node:path";
import { BrowserWindow, ipcMain } from "electron";
import type { UserMessagePart } from "../../../src/messageParts.js";
import type { AgentRuleScope } from "../../agentSettingsTypes.js";
import { removeThreadSnapshots } from "../../agent/agentSnapshotStore.js";
import {
  applyAgentDiffChunk,
  applyAgentPatchItems,
  formatAgentApplyFooter,
  formatAgentApplyIncremental,
} from "../../agent/applyAgentDiffs.js";
import {
  clearManagedAgentsForThread,
  getManagedAgentSession,
  type ManagedAgentUiEvent,
} from "../../agent/managedSubagents.js";
import { countDiffLinesInChunk } from "../../diffLineCount.js";
import { ensureWorkspaceFileIndex } from "../../workspaceFileIndex.js";
import { recordAgentLineDelta } from "../../workspaceUsageStats.js";
import { buildThreadTitleRuleAppend, prepareUserTurnForChat } from "../../llm/agentMessagePrep.js";
import { type ComposerMode, parseComposerMode } from "../../llm/composerMode.js";
import { mergeAgentWithPluginRuntime } from "../../plugins/pluginRuntimeService.js";
import {
  appendRuleCreatorPathLock,
  buildRuleCreatorSystemAppend,
  formatRuleCreatorUserBubble,
} from "../../ruleCreatorPrompt.js";
import { getSettings } from "../../settingsStore.js";
import {
  buildSkillCreatorSystemAppend,
  formatSkillCreatorUserBubble,
  type SkillCreatorScope,
} from "../../skillCreatorPrompt.js";
import {
  buildSubagentCreatorSystemAppend,
  formatSubagentCreatorUserBubble,
  type SubagentCreatorScope,
} from "../../subagentCreatorPrompt.js";
import {
  isTimestampToday,
  pruneSummaryCache,
  summarizeThreadForSidebarWithMeta,
  type ThreadRowSummary,
} from "../../threadListSummary.js";
import {
  appendMessage,
  appendToLastAssistant,
  createThread,
  deleteThread,
  ensureDefaultThread,
  getCurrentThreadId,
  getAgentSession,
  getExecutedPlanFileKeys,
  getThread,
  listThreads,
  markPlanFileExecuted,
  replaceFromUserVisibleIndex,
  selectThread,
  setThreadTitle,
  type ThreadRecord,
} from "../../threadStore.js";
import {
  mergeAgentWithProjectSlice,
  readWorkspaceAgentProjectSlice,
} from "../../workspaceAgentStore.js";
import { senderWorkspaceRoot, workspaceRootsEqual } from "../agentRuntime.js";
import {
  activeUsageStatsDir,
  agentRevertSnapshotsByThread,
  preflightAbortByThread,
  queueThreadTitleGeneration,
  runChatStream,
} from "../chatRuntime.js";
import {
  appendMemoryAndRetrievalContext,
  appendPlanExecuteToSystem,
  logChatPipelineLatency,
  resolveWorkspaceScopeForThreads,
  throwIfAbortRequested,
} from "../registerSharedHelpers.js";

export function registerThreadRuntimeHandlers(): void {
  // 每处理 BATCH_SIZE 条 thread 后通过 setImmediate 让出一次主进程事件循环，
  // 防止 summarizeThreadForSidebar 对大量/长消息的 thread 进行批量 diff 扫描时
  // 阻塞主进程，导致 Electron 窗口拖动等原生事件无法响应。
  const THREAD_SUMMARIZE_BATCH = 8;
  const THREAD_CACHED_ROW_BATCH = 64;
  function yieldToEventLoop(): Promise<void> {
    return new Promise((resolve) => setImmediate(resolve));
  }

  type ThreadListVersion = {
    id: string;
    updatedAt: number;
  };

  type ThreadSidebarLightRow = {
    id: string;
    title: string;
    updatedAt: number;
    createdAt: number;
    previewCount: number;
    hasUserMessages: boolean;
    isAwaitingReply: boolean;
    isToday: boolean;
    tokenUsage: ThreadRecord["tokenUsage"];
    fileStateCount: number;
  };

  type ThreadSidebarRow = {
    id: string;
    title: string;
    updatedAt: number;
    createdAt: number;
    isToday: boolean;
    tokenUsage: ThreadRecord["tokenUsage"];
    fileStateCount: number;
  } & ThreadRowSummary;

  function collectThreadLightStats(t: ThreadRecord): {
    previewCount: number;
    hasUserMessages: boolean;
    lastVisibleRole: "user" | "assistant" | null;
  } {
    let previewCount = 0;
    let hasUserMessages = false;
    let lastVisibleRole: "user" | "assistant" | null = null;
    for (const message of t.messages) {
      if (message.role === "system") {
        continue;
      }
      previewCount += 1;
      if (
        message.role === "user" &&
        !hasUserMessages &&
        /\S/.test(message.content)
      ) {
        hasUserMessages = true;
      }
      if (message.role === "user" || message.role === "assistant") {
        lastVisibleRole = message.role;
      }
    }
    return { hasUserMessages, lastVisibleRole, previewCount };
  }

  function buildThreadSidebarLightRow(
    t: ThreadRecord,
    now: number
  ): ThreadSidebarLightRow {
    const stats = collectThreadLightStats(t);
    return {
      createdAt: t.createdAt,
      fileStateCount: t.fileStates ? Object.keys(t.fileStates).length : 0,
      hasUserMessages: stats.hasUserMessages,
      id: t.id,
      isAwaitingReply: stats.lastVisibleRole === "user",
      isToday: isTimestampToday(t.updatedAt, now),
      previewCount: stats.previewCount,
      title: t.title,
      tokenUsage: t.tokenUsage,
      updatedAt: t.updatedAt,
    };
  }

  function buildThreadSidebarRow(
    t: ThreadRecord,
    now: number,
    workspaceRoot: string | null | undefined
  ): { row: ThreadSidebarRow; cacheHit: boolean } {
    const { summary, cacheHit } = summarizeThreadForSidebarWithMeta(
      t,
      workspaceRoot
    );
    return {
      cacheHit,
      row: {
        createdAt: t.createdAt,
        fileStateCount: t.fileStates ? Object.keys(t.fileStates).length : 0,
        id: t.id,
        isToday: isTimestampToday(t.updatedAt, now),
        title: t.title,
        tokenUsage: t.tokenUsage,
        updatedAt: t.updatedAt,
        ...summary,
      },
    };
  }

  function parseRequestedThreadVersions(
    rawVersions: unknown
  ): Map<string, number> | null {
    if (!Array.isArray(rawVersions) || rawVersions.length === 0) {
      return null;
    }
    const versions = new Map<string, number>();
    for (const item of rawVersions) {
      if (!item || typeof item !== "object") {
        continue;
      }
      const rec = item as Partial<ThreadListVersion>;
      const id = typeof rec.id === "string" ? rec.id : "";
      const updatedAt =
        typeof rec.updatedAt === "number" ? rec.updatedAt : Number.NaN;
      if (id && Number.isFinite(updatedAt)) {
        versions.set(id, updatedAt);
      }
    }
    return versions.size > 0 ? versions : null;
  }

  ipcMain.handle("threads:listLight", async (event) => {
    const t0 = performance.now();
    const scope = senderWorkspaceRoot(event);
    ensureDefaultThread(scope);
    const now = Date.now();
    const raw = listThreads(scope);
    const threads = raw.map((t) => buildThreadSidebarLightRow(t, now));
    console.log(
      `[perf][main] threads:listLight total=${(performance.now() - t0).toFixed(1)}ms count=${threads.length}`
    );
    return { currentId: getCurrentThreadId(scope), threads };
  });

  ipcMain.handle("threads:listDetails", async (event, rawVersions: unknown) => {
    const t0 = performance.now();
    const scope = senderWorkspaceRoot(event);
    ensureDefaultThread(scope);
    const now = Date.now();
    const raw = listThreads(scope);
    const requestedVersions = parseRequestedThreadVersions(rawVersions);
    console.log(
      `[perf][main] threads:listDetails listThreads=${(performance.now() - t0).toFixed(1)}ms count=${raw.length}`
    );
    const threads = [];
    let cacheHits = 0;
    let cacheMissesSinceYield = 0;
    let rowsSinceYield = 0;
    for (let i = 0; i < raw.length; i++) {
      const t = raw[i]!;
      if (requestedVersions && requestedVersions.get(t.id) !== t.updatedAt) {
        continue;
      }
      const { row, cacheHit } = buildThreadSidebarRow(t, now, scope);
      threads.push(row);
      cacheHits += cacheHit ? 1 : 0;
      cacheMissesSinceYield += cacheHit ? 0 : 1;
      rowsSinceYield += 1;
      if (
        cacheMissesSinceYield >= THREAD_SUMMARIZE_BATCH ||
        rowsSinceYield >= THREAD_CACHED_ROW_BATCH
      ) {
        cacheMissesSinceYield = 0;
        rowsSinceYield = 0;
        await yieldToEventLoop();
      }
    }
    console.log(
      `[perf][main] threads:listDetails total=${(performance.now() - t0).toFixed(1)}ms summarized=${threads.length} cacheHits=${cacheHits}`
    );
    // Prune cached summaries for threads that no longer exist in this workspace.
    pruneSummaryCache(new Set(raw.map((t) => t.id)), scope);
    return { currentId: getCurrentThreadId(scope), threads };
  });

  ipcMain.handle("threads:list", async (event) => {
    const t0 = performance.now();
    const scope = senderWorkspaceRoot(event);
    ensureDefaultThread(scope);
    const now = Date.now();
    const raw = listThreads(scope);
    console.log(
      `[perf][main] threads:list listThreads=${(performance.now() - t0).toFixed(1)}ms count=${raw.length}`
    );
    const threads = [];
    let cacheHits = 0;
    let cacheMissesSinceYield = 0;
    let rowsSinceYield = 0;
    for (let i = 0; i < raw.length; i++) {
      const t = raw[i]!;
      const { row, cacheHit } = buildThreadSidebarRow(t, now, scope);
      threads.push(row);
      cacheHits += cacheHit ? 1 : 0;
      cacheMissesSinceYield += cacheHit ? 0 : 1;
      rowsSinceYield += 1;
      if (
        cacheMissesSinceYield >= THREAD_SUMMARIZE_BATCH ||
        rowsSinceYield >= THREAD_CACHED_ROW_BATCH
      ) {
        cacheMissesSinceYield = 0;
        rowsSinceYield = 0;
        await yieldToEventLoop();
      }
    }
    console.log(
      `[perf][main] threads:list total=${(performance.now() - t0).toFixed(1)}ms summarized=${threads.length} cacheHits=${cacheHits}`
    );
    pruneSummaryCache(new Set(raw.map((t) => t.id)), scope);
    return { currentId: getCurrentThreadId(scope), threads };
  });

  ipcMain.handle(
    "threads:listAgentSidebar",
    async (event, rawPaths: unknown) => {
      const activeRoot = senderWorkspaceRoot(event);
      const paths = Array.isArray(rawPaths)
        ? rawPaths
            .map((p) => String(p ?? "").trim())
            .filter((p) => p.length > 0)
        : [];
      const now = Date.now();
      const workspaces = [];
      for (const dirPath of paths) {
        let resolved: string;
        try {
          resolved = path.resolve(dirPath);
          if (
            !fs.existsSync(resolved) ||
            !fs.statSync(resolved).isDirectory()
          ) {
            workspaces.push({
              currentId: null as string | null,
              requestedPath: dirPath,
              resolvedPath: null as string | null,
              threads: [],
            });
            continue;
          }
        } catch {
          workspaces.push({
            currentId: null,
            requestedPath: dirPath,
            resolvedPath: null,
            threads: [],
          });
          continue;
        }
        if (activeRoot && workspaceRootsEqual(resolved, activeRoot)) {
          ensureDefaultThread(activeRoot);
        }
        const raw = listThreads(resolved);
        const threads = [];
        let cacheMissesSinceYield = 0;
        let rowsSinceYield = 0;
        for (let i = 0; i < raw.length; i++) {
          const t = raw[i]!;
          const { row, cacheHit } = buildThreadSidebarRow(t, now, resolved);
          threads.push(row);
          cacheMissesSinceYield += cacheHit ? 0 : 1;
          rowsSinceYield += 1;
          if (
            cacheMissesSinceYield >= THREAD_SUMMARIZE_BATCH ||
            rowsSinceYield >= THREAD_CACHED_ROW_BATCH
          ) {
            cacheMissesSinceYield = 0;
            rowsSinceYield = 0;
            await yieldToEventLoop();
          }
        }
        pruneSummaryCache(new Set(raw.map((t) => t.id)), resolved);
        workspaces.push({
          currentId: getCurrentThreadId(resolved),
          requestedPath: dirPath,
          resolvedPath: resolved,
          threads,
        });
      }
      return { workspaces };
    }
  );

  ipcMain.handle("threads:fileStates", (_e, threadId: string) => {
    const t = getThread(threadId);
    if (!t) {
      return { ok: false as const };
    }
    return { fileStates: t.fileStates ?? {}, ok: true as const };
  });

  ipcMain.handle("threads:messages", (_e, threadId: string) => {
    const t = getThread(threadId);
    if (!t) {
      return { ok: false as const };
    }
    return {
      agentSession:
        getManagedAgentSession(threadId) ?? getAgentSession(threadId),
      messages: t.messages.filter((m) => m.role !== "system"),
      ok: true as const,
      schemaVersion: t.schemaVersion,
      teamSession: t.teamSession ?? null,
    };
  });

  ipcMain.handle("threads:create", (event) => {
    const t = createThread(senderWorkspaceRoot(event));
    return { id: t.id };
  });

  ipcMain.handle(
    "threads:select",
    (event, id: string, workspaceRootOverride?: unknown) => {
      const scope = resolveWorkspaceScopeForThreads(
        event,
        workspaceRootOverride
      );
      const t = selectThread(scope, id);
      return { ok: !!t };
    }
  );

  ipcMain.handle(
    "threads:delete",
    (event, id: string, workspaceRootOverride?: unknown) => {
      const scope = resolveWorkspaceScopeForThreads(
        event,
        workspaceRootOverride
      );
      deleteThread(scope, id);
      ensureDefaultThread(scope);
      // 该 thread 的撤销快照彻底失效，连内存和磁盘一起清理。
      const tid = String(id ?? "");
      if (tid) {
        agentRevertSnapshotsByThread.delete(tid);
        removeThreadSnapshots(tid);
      }
      return { currentId: getCurrentThreadId(scope), ok: true as const };
    }
  );

  ipcMain.handle(
    "threads:rename",
    (event, id: string, title: string, workspaceRootOverride?: unknown) => {
      const scope = resolveWorkspaceScopeForThreads(
        event,
        workspaceRootOverride
      );
      const ok = setThreadTitle(scope, String(id ?? ""), String(title ?? ""));
      return { ok };
    }
  );

  ipcMain.handle("threads:getExecutedPlanKeys", (_e, threadId: string) => {
    const id = String(threadId ?? "");
    if (!id) {
      return { ok: false as const };
    }
    return { keys: getExecutedPlanFileKeys(id), ok: true as const };
  });

  ipcMain.handle(
    "threads:markPlanExecuted",
    (_e, payload: { threadId?: string; pathKey?: string }) => {
      const threadId = String(payload?.threadId ?? "");
      const pathKey = String(payload?.pathKey ?? "");
      if (!threadId || !pathKey) {
        return { ok: false as const };
      }
      markPlanFileExecuted(threadId, pathKey);
      return { ok: true as const };
    }
  );

  ipcMain.handle(
    "agent:applyDiffChunk",
    (event, payload: { threadId?: string; chunk?: string }) => {
      const threadId = String(payload?.threadId ?? "");
      const chunk = typeof payload?.chunk === "string" ? payload.chunk : "";
      if (!threadId || !chunk) {
        return {
          applied: [] as string[],
          failed: [{ path: "(invalid)", reason: "参数无效" }],
        };
      }
      const ar = applyAgentDiffChunk(chunk, senderWorkspaceRoot(event));
      const statsDir = activeUsageStatsDir();
      if (statsDir && ar.applied.length > 0) {
        const { add, del } = countDiffLinesInChunk(chunk);
        recordAgentLineDelta(statsDir, { add, del });
      }
      const inc = formatAgentApplyIncremental(ar);
      if (inc) {
        appendToLastAssistant(threadId, inc);
      }
      return ar;
    }
  );

  ipcMain.handle(
    "agent:applyDiffChunks",
    (
      event,
      payload: { threadId?: string; items?: { id?: string; chunk?: string }[] }
    ) => {
      const threadId = String(payload?.threadId ?? "");
      const raw = Array.isArray(payload?.items) ? payload!.items : [];
      const items = raw
        .map((x) => ({
          chunk: typeof x?.chunk === "string" ? x.chunk : "",
          id: typeof x?.id === "string" ? x.id : "",
        }))
        .filter((x) => x.id && x.chunk);
      if (!threadId || items.length === 0) {
        return {
          applied: [] as string[],
          failed: [{ path: "(invalid)", reason: "参数无效" }],
          succeededIds: [] as string[],
        };
      }
      const ar = applyAgentPatchItems(items, senderWorkspaceRoot(event));
      const statsDir = activeUsageStatsDir();
      if (statsDir && ar.succeededIds.length > 0) {
        const ok = new Set(ar.succeededIds);
        for (const it of items) {
          if (ok.has(it.id)) {
            const { add, del } = countDiffLinesInChunk(it.chunk);
            recordAgentLineDelta(statsDir, { add, del });
          }
        }
      }
      const { succeededIds, ...rest } = ar;
      const foot = formatAgentApplyFooter(rest);
      if (foot) {
        appendToLastAssistant(threadId, foot);
      }
      return ar;
    }
  );

  function sanitizeUserMessagePartsPayload(
    raw: unknown
  ): UserMessagePart[] | undefined {
    if (!Array.isArray(raw) || raw.length === 0) {
      return;
    }
    const out: UserMessagePart[] = [];
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const r = item as Record<string, unknown>;
      const kind = r.kind;
      if (kind === "text") {
        const text = typeof r.text === "string" ? r.text : "";
        if (text.length > 0) out.push({ kind: "text", text });
      } else if (kind === "command") {
        const cmd = typeof r.command === "string" ? r.command : "";
        if (cmd.length > 0) out.push({ command: cmd, kind: "command" });
      } else if (kind === "file_ref") {
        const rel = typeof r.relPath === "string" ? r.relPath.trim() : "";
        if (rel.length > 0) out.push({ kind: "file_ref", relPath: rel });
      } else if (kind === "image_ref") {
        const rel = typeof r.relPath === "string" ? r.relPath.trim() : "";
        const mimeType = typeof r.mimeType === "string" ? r.mimeType : "";
        if (rel.length === 0) continue;
        out.push({
          height: typeof r.height === "number" ? r.height : 0,
          kind: "image_ref",
          mimeType: mimeType || "application/octet-stream",
          relPath: rel,
          sha256: typeof r.sha256 === "string" ? r.sha256 : "",
          sizeBytes: typeof r.sizeBytes === "number" ? r.sizeBytes : 0,
          width: typeof r.width === "number" ? r.width : 0,
        });
      } else if (kind === "skill_invoke") {
        const rawSlug =
          typeof r.slug === "string" ? r.slug.trim().replace(/^\.\//, "") : "";
        const name = typeof r.name === "string" ? r.name.trim() : "";
        if (rawSlug.length === 0) continue;
        out.push({
          kind: "skill_invoke",
          name: name.length > 0 ? name : rawSlug,
          slug: rawSlug,
        });
      }
    }
    return out.length > 0 ? out : undefined;
  }

  ipcMain.handle(
    "chat:send",
    async (
      event,
      payload: {
        threadId: string;
        text: string;
        parts?: unknown;
        mode?: string;
        modelId?: string;
        streamNonce?: number;
        skillCreator?: { userNote: string; scope: SkillCreatorScope };
        ruleCreator?: {
          userNote: string;
          ruleScope: AgentRuleScope;
          globPattern?: string;
        };
        subagentCreator?: { userNote: string; scope: SubagentCreatorScope };
        /** Plan Build：完整计划写入系统上下文，可见用户气泡仅短触发语 */
        planExecute?: {
          fromAbsPath?: string;
          inlineMarkdown?: string;
          planTitle?: string;
        };
      }
    ) => {
      const { threadId, text } = payload;
      const streamNonce =
        typeof payload.streamNonce === "number"
          ? payload.streamNonce
          : undefined;
      const mode = parseComposerMode(payload.mode);
      const rawMid = payload.modelId;
      const modelSelection = typeof rawMid === "string" ? rawMid.trim() : "";
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) {
        return { error: "no-window" as const, ok: false as const };
      }
      if (!modelSelection || modelSelection.toLowerCase() === "auto") {
        return { error: "no-model" as const, ok: false as const };
      }

      const chatSendLatencyT0 = Date.now();
      logChatPipelineLatency(
        "chat:ipc",
        threadId,
        chatSendLatencyT0,
        "chat:send entered",
        {
          mode: String(mode),
          streamNonce: typeof streamNonce === "number" ? streamNonce : -1,
        }
      );
      const preflightAc = new AbortController();
      preflightAbortByThread.get(threadId)?.abort();
      preflightAbortByThread.set(threadId, preflightAc);

      try {
        const settings = getSettings();
        const root = senderWorkspaceRoot(event);
        let workspaceFiles: string[] = [];
        if (root) {
          try {
            workspaceFiles = await ensureWorkspaceFileIndex(
              root,
              preflightAc.signal
            );
          } catch {
            workspaceFiles = [];
          }
        }
        throwIfAbortRequested(
          preflightAc.signal,
          threadId,
          "ensureWorkspaceFileIndex"
        );
        logChatPipelineLatency(
          "chat:ipc",
          threadId,
          chatSendLatencyT0,
          "after ensureWorkspaceFileIndex",
          {
            fileCount: workspaceFiles.length,
            hasRoot: Boolean(root),
          }
        );
        const projectAgent = readWorkspaceAgentProjectSlice(root);
        const agentForTurn = mergeAgentWithPluginRuntime(
          mergeAgentWithProjectSlice(settings.agent, projectAgent),
          root
        );
        const lang = settings.language ?? "fr";
        const threadTitleRuleContext = buildThreadTitleRuleAppend({
          agent: agentForTurn,
          uiLanguage: lang,
          workspaceRoot: root,
        });

        const skillIn = payload.skillCreator;
        if (skillIn && typeof skillIn.userNote === "string") {
          /** Slash /create-skill：固定 Agent，否则 Plan 无写盘工具、Ask 无工具 */
          const creatorAgentMode: ComposerMode = "agent";
          const scope: SkillCreatorScope =
            skillIn.scope === "project" ? "project" : "user";
          if (scope === "project" && !root) {
            return { error: "no-workspace" as const, ok: false as const };
          }
          const prepared = prepareUserTurnForChat(
            skillIn.userNote,
            agentForTurn,
            root,
            workspaceFiles,
            lang
          );
          const visible = formatSkillCreatorUserBubble(
            scope,
            lang,
            skillIn.userNote
          );
          const skillBlock = buildSkillCreatorSystemAppend(scope, lang, root);
          let finalSystemAppend = prepared.agentSystemAppend
            ? `${prepared.agentSystemAppend}\n\n---\n\n${skillBlock}`
            : skillBlock;
          finalSystemAppend = await appendMemoryAndRetrievalContext({
            base: finalSystemAppend,
            mode: creatorAgentMode,
            root,
            settings,
            signal: preflightAc.signal,
          });
          throwIfAbortRequested(
            preflightAc.signal,
            threadId,
            "skillCreator preflight"
          );
          finalSystemAppend = appendPlanExecuteToSystem(
            finalSystemAppend,
            payload.planExecute,
            root
          );
          const t = appendMessage(threadId, { content: visible, role: "user" });
          if (
            t.titleSource !== "manual" &&
            t.messages.filter((message) => message.role === "user").length === 1
          ) {
            queueThreadTitleGeneration({
              description: visible,
              modelSelection,
              ruleContext: threadTitleRuleContext,
              sender: event.sender,
              settings,
              threadId,
            });
          }
          runChatStream(
            win,
            threadId,
            t.messages,
            creatorAgentMode,
            modelSelection,
            finalSystemAppend,
            streamNonce,
            prepared.readableRoots
          );
          return { ok: true as const };
        }

        const ruleIn = payload.ruleCreator;
        if (ruleIn && typeof ruleIn.userNote === "string") {
          const creatorAgentMode: ComposerMode = "agent";
          const ruleScope: AgentRuleScope =
            ruleIn.ruleScope === "glob" || ruleIn.ruleScope === "manual"
              ? ruleIn.ruleScope
              : "always";
          const prepared = prepareUserTurnForChat(
            ruleIn.userNote,
            agentForTurn,
            root,
            workspaceFiles,
            lang
          );
          const visible = formatRuleCreatorUserBubble(
            ruleScope,
            ruleIn.globPattern,
            lang,
            ruleIn.userNote
          );
          const ruleBlock = buildRuleCreatorSystemAppend(
            ruleScope,
            ruleIn.globPattern,
            lang,
            root
          );
          let finalSystemAppend = prepared.agentSystemAppend
            ? `${prepared.agentSystemAppend}\n\n---\n\n${ruleBlock}`
            : ruleBlock;
          finalSystemAppend = await appendMemoryAndRetrievalContext({
            base: finalSystemAppend,
            mode: creatorAgentMode,
            root,
            settings,
            signal: preflightAc.signal,
          });
          throwIfAbortRequested(
            preflightAc.signal,
            threadId,
            "ruleCreator preflight"
          );
          finalSystemAppend = appendPlanExecuteToSystem(
            finalSystemAppend,
            payload.planExecute,
            root
          );
          finalSystemAppend = appendRuleCreatorPathLock(
            finalSystemAppend,
            lang,
            Boolean(root)
          );
          const t = appendMessage(threadId, { content: visible, role: "user" });
          if (
            t.titleSource !== "manual" &&
            t.messages.filter((message) => message.role === "user").length === 1
          ) {
            queueThreadTitleGeneration({
              description: visible,
              modelSelection,
              ruleContext: threadTitleRuleContext,
              sender: event.sender,
              settings,
              threadId,
            });
          }
          runChatStream(
            win,
            threadId,
            t.messages,
            creatorAgentMode,
            modelSelection,
            finalSystemAppend,
            streamNonce,
            prepared.readableRoots
          );
          return { ok: true as const };
        }

        const subIn = payload.subagentCreator;
        if (subIn && typeof subIn.userNote === "string") {
          const creatorAgentMode: ComposerMode = "agent";
          const scope: SubagentCreatorScope =
            subIn.scope === "project" ? "project" : "user";
          if (scope === "project" && !root) {
            return { error: "no-workspace" as const, ok: false as const };
          }
          const prepared = prepareUserTurnForChat(
            subIn.userNote,
            agentForTurn,
            root,
            workspaceFiles,
            lang
          );
          const visible = formatSubagentCreatorUserBubble(
            scope,
            lang,
            subIn.userNote
          );
          const subBlock = buildSubagentCreatorSystemAppend(scope, lang, root);
          let finalSystemAppend = prepared.agentSystemAppend
            ? `${prepared.agentSystemAppend}\n\n---\n\n${subBlock}`
            : subBlock;
          finalSystemAppend = await appendMemoryAndRetrievalContext({
            base: finalSystemAppend,
            mode: creatorAgentMode,
            root,
            settings,
            signal: preflightAc.signal,
          });
          throwIfAbortRequested(
            preflightAc.signal,
            threadId,
            "subagentCreator preflight"
          );
          finalSystemAppend = appendPlanExecuteToSystem(
            finalSystemAppend,
            payload.planExecute,
            root
          );
          const t = appendMessage(threadId, { content: visible, role: "user" });
          if (
            t.titleSource !== "manual" &&
            t.messages.filter((message) => message.role === "user").length === 1
          ) {
            queueThreadTitleGeneration({
              description: visible,
              modelSelection,
              ruleContext: threadTitleRuleContext,
              sender: event.sender,
              settings,
              threadId,
            });
          }
          runChatStream(
            win,
            threadId,
            t.messages,
            creatorAgentMode,
            modelSelection,
            finalSystemAppend,
            streamNonce,
            prepared.readableRoots
          );
          return { ok: true as const };
        }

        const { userText, agentSystemAppend, readableRoots } =
          prepareUserTurnForChat(
            text,
            agentForTurn,
            root,
            workspaceFiles,
            lang
          );

        let finalSystemAppend = agentSystemAppend;
        finalSystemAppend = await appendMemoryAndRetrievalContext({
          base: finalSystemAppend,
          mode,
          root,
          settings,
          signal: preflightAc.signal,
        });
        throwIfAbortRequested(preflightAc.signal, threadId, "chat preflight");
        logChatPipelineLatency(
          "chat:ipc",
          threadId,
          chatSendLatencyT0,
          "after appendMemoryAndRetrievalContext",
          {
            mode: String(mode),
          }
        );

        finalSystemAppend = appendPlanExecuteToSystem(
          finalSystemAppend,
          payload.planExecute,
          root
        );

        const userParts = sanitizeUserMessagePartsPayload(payload.parts);
        const t = appendMessage(
          threadId,
          userParts
            ? { content: userText, parts: userParts, role: "user" }
            : { content: userText, role: "user" }
        );
        if (
          t.titleSource !== "manual" &&
          t.messages.filter((message) => message.role === "user").length === 1
        ) {
          queueThreadTitleGeneration({
            description: userText,
            modelSelection,
            ruleContext: threadTitleRuleContext,
            sender: event.sender,
            settings,
            threadId,
          });
        }
        logChatPipelineLatency(
          "chat:ipc",
          threadId,
          chatSendLatencyT0,
          "before runChatStream (IPC returns soon)",
          {
            persistedMsgCount: t.messages.length,
          }
        );
        runChatStream(
          win,
          threadId,
          t.messages,
          mode,
          modelSelection,
          finalSystemAppend,
          streamNonce,
          readableRoots
        );

        return { ok: true as const };
      } catch (e) {
        if (
          preflightAc.signal.aborted ||
          (e instanceof Error && e.name === "AbortError")
        ) {
          return { error: "aborted" as const, ok: false as const };
        }
        throw e;
      } finally {
        if (preflightAbortByThread.get(threadId) === preflightAc) {
          preflightAbortByThread.delete(threadId);
        }
      }
    }
  );

  ipcMain.handle(
    "chat:editResend",
    async (
      event,
      payload: {
        threadId: string;
        visibleIndex: number;
        text: string;
        parts?: unknown;
        mode?: string;
        modelId?: string;
        streamNonce?: number;
      }
    ) => {
      const { threadId, visibleIndex, text } = payload;
      const streamNonce =
        typeof payload.streamNonce === "number"
          ? payload.streamNonce
          : undefined;
      const mode = parseComposerMode(payload.mode);
      const rawMid = payload.modelId;
      const modelSelection = typeof rawMid === "string" ? rawMid.trim() : "";
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) {
        return { error: "no-window" as const, ok: false as const };
      }
      if (!modelSelection || modelSelection.toLowerCase() === "auto") {
        return { error: "no-model" as const, ok: false as const };
      }
      const trimmed = typeof text === "string" ? text.trim() : "";
      if (!trimmed) {
        return { error: "empty-text" as const, ok: false as const };
      }
      if (!Number.isInteger(visibleIndex) || visibleIndex < 0) {
        return { error: "bad-index" as const, ok: false as const };
      }
      const preflightAc = new AbortController();
      preflightAbortByThread.get(threadId)?.abort();
      preflightAbortByThread.set(threadId, preflightAc);
      try {
        const settings = getSettings();
        const root = senderWorkspaceRoot(event);
        let workspaceFiles: string[] = [];
        if (root) {
          try {
            workspaceFiles = await ensureWorkspaceFileIndex(
              root,
              preflightAc.signal
            );
          } catch {
            workspaceFiles = [];
          }
        }
        throwIfAbortRequested(
          preflightAc.signal,
          threadId,
          "editResend ensureWorkspaceFileIndex"
        );
        const projectAgent = readWorkspaceAgentProjectSlice(root);
        const agentForTurn = mergeAgentWithPluginRuntime(
          mergeAgentWithProjectSlice(settings.agent, projectAgent),
          root
        );
        const lang = settings.language ?? "fr";
        const threadTitleRuleContext = buildThreadTitleRuleAppend({
          agent: agentForTurn,
          uiLanguage: lang,
          workspaceRoot: root,
        });
        const { userText, agentSystemAppend, readableRoots } =
          prepareUserTurnForChat(
            trimmed,
            agentForTurn,
            root,
            workspaceFiles,
            lang
          );

        let finalSystemAppend = agentSystemAppend;
        finalSystemAppend = await appendMemoryAndRetrievalContext({
          base: finalSystemAppend,
          mode,
          root,
          settings,
          signal: preflightAc.signal,
        });
        throwIfAbortRequested(
          preflightAc.signal,
          threadId,
          "editResend preflight"
        );

        const editParts = sanitizeUserMessagePartsPayload(payload.parts);
        const t = replaceFromUserVisibleIndex(
          threadId,
          visibleIndex,
          userText,
          editParts
        );
        clearManagedAgentsForThread({
          emit: (evt: ManagedAgentUiEvent) => event.sender.send("mai-coder:chat", evt),
          threadId,
        });
        if (visibleIndex === 0 && t.titleSource !== "manual") {
          queueThreadTitleGeneration({
            description: userText,
            modelSelection,
            ruleContext: threadTitleRuleContext,
            sender: event.sender,
            settings,
            threadId,
          });
        }
        runChatStream(
          win,
          threadId,
          t.messages,
          mode,
          modelSelection,
          finalSystemAppend,
          streamNonce,
          readableRoots
        );
        return { ok: true as const };
      } catch (e) {
        if (
          preflightAc.signal.aborted ||
          (e instanceof Error && e.name === "AbortError")
        ) {
          return { error: "aborted" as const, ok: false as const };
        }
        return { error: "replace-failed" as const, ok: false as const };
      } finally {
        if (preflightAbortByThread.get(threadId) === preflightAc) {
          preflightAbortByThread.delete(threadId);
        }
      }
    }
  );

}
