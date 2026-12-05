import * as fs from "node:fs";
import * as path from "node:path";
import { applyPatch } from "diff";
import { app, ipcMain } from "electron";
import { flushThreadSnapshots, removeThreadSnapshots } from "../../agent/agentSnapshotStore.js";
import {
  attachManagedAgentEmitter,
  closeManagedAgent,
  closeManagedAgentsForThread,
  getManagedAgentSession,
  resumeManagedAgent,
  sendInputToManagedAgent,
  waitForManagedAgents,
} from "../../agent/managedSubagents.js";
import type { MistakeLimitDecision } from "../../agent/mistakeLimitGate.js";
import { resolveMistakeLimitRecovery } from "../../agent/mistakeLimitGate.js";
import {
  abortPlanQuestionWaitersForThread,
  resolvePlanQuestionTool,
} from "../../agent/planQuestionTool.js";
import {
  abortRequestUserInputWaitersForThread,
  resolveRequestUserInput,
} from "../../agent/requestUserInputTool.js";
import {
  abortTeamPlanApprovalForThread,
  resolveTeamPlanApproval,
} from "../../agent/teamPlanApprovalTool.js";
import { resolveToolApproval } from "../../agent/toolApprovalGate.js";
import { getWorkspaceLspManagerForWebContents } from "../../lspSessionsByWebContents.js";
import { getSettings } from "../../settingsStore.js";
import {
  getAgentSession,
  getContextCompactState,
  getDeferredToolState,
  getThread,
  getToolResultReplacementState,
  saveContextCompactState,
  saveDeferredToolState,
  savePlan,
  saveToolResultReplacementState,
} from "../../threadStore.js";
import { resolveWorkspacePath } from "../../workspace.js";
import { senderWorkspaceRoot } from "../agentRuntime.js";
import {
  abortByThread,
  agentRevertSnapshotsByThread,
  mistakeLimitWaiters,
  preflightAbortByThread,
  resolveManagedAgentLoopOptions,
  toolApprovalWaiters,
} from "../chatRuntime.js";
import {
  contentsEqual,
  normalizePatchChunk,
  readWorkspaceTextFileIfExists,
  reverseUnifiedPatch,
  writeWorkspaceTextFilePreservingEncoding,
} from "../registerSharedHelpers.js";

export function registerAgentSessionHandlers(): void {
  ipcMain.handle("chat:abort", (_e, threadId: string) => {
    abortPlanQuestionWaitersForThread(threadId);
    abortRequestUserInputWaitersForThread(threadId);
    abortTeamPlanApprovalForThread(threadId);
    preflightAbortByThread.get(threadId)?.abort();
    preflightAbortByThread.delete(threadId);
    abortByThread.get(threadId)?.abort();
    abortByThread.delete(threadId);
    closeManagedAgentsForThread({ suppressCompletionEmit: true, threadId });
    const prefix = `ta-${threadId}-`;
    for (const [id, fn] of [...toolApprovalWaiters.entries()]) {
      if (id.startsWith(prefix)) {
        toolApprovalWaiters.delete(id);
        fn(false);
      }
    }
    const prefixMl = `ml-${threadId}-`;
    for (const [id, fn] of [...mistakeLimitWaiters.entries()]) {
      if (id.startsWith(prefixMl)) {
        mistakeLimitWaiters.delete(id);
        fn({ action: "stop" });
      }
    }
    return { ok: true };
  });

  ipcMain.handle("agent:getSession", (event, threadId: string) => {
    const session =
      getManagedAgentSession(String(threadId ?? "").trim()) ??
      getAgentSession(String(threadId ?? "").trim()) ??
      null;
    if (session) {
      attachManagedAgentEmitter(String(threadId ?? "").trim(), (evt) => {
        event.sender.send("mai-coder:chat", evt);
      });
    }
    return { ok: true as const, session };
  });

  ipcMain.handle(
    "agent:sendInput",
    async (
      event,
      payload: {
        threadId?: string;
        agentId?: string;
        message?: string;
        interrupt?: boolean;
      }
    ) => {
      const threadId = String(payload?.threadId ?? "").trim();
      const agentId = String(payload?.agentId ?? "").trim();
      const message = String(payload?.message ?? "").trim();
      if (!threadId || !agentId || !message) {
        return { error: "missing agent input payload", ok: false as const };
      }
      const workspaceRoot = senderWorkspaceRoot(event);
      const settings = getSettings();
      const options = resolveManagedAgentLoopOptions(
        settings,
        workspaceRoot,
        getWorkspaceLspManagerForWebContents(event.sender),
        event.sender.id
      );
      if (!options) {
        return { error: "no-model", ok: false as const };
      }
      options.deferredToolState = getDeferredToolState(threadId);
      options.onDeferredToolStateChange = (state) =>
        saveDeferredToolState(threadId, state);
      options.contextCompactState = getContextCompactState(threadId);
      options.onContextCompactStateChange = (state) =>
        saveContextCompactState(threadId, state);
      options.toolResultReplacementState =
        getToolResultReplacementState(threadId);
      options.onToolResultReplacementStateChange = (state) =>
        saveToolResultReplacementState(threadId, state);
      const send = (
        evt: import("../../agent/managedSubagents.js").ManagedAgentUiEvent
      ) => event.sender.send("mai-coder:chat", evt);
      const result = await sendInputToManagedAgent({
        agentId,
        emit: send,
        interrupt: payload?.interrupt === true,
        message,
        options,
        settings,
        threadId,
      });
      return result.ok
        ? { ok: true as const }
        : { error: result.error, ok: false as const };
    }
  );

  ipcMain.handle(
    "agent:wait",
    async (
      _event,
      payload: { threadId?: string; agentIds?: string[]; timeoutMs?: number }
    ) => {
      const threadId = String(payload?.threadId ?? "").trim();
      const agentIds = Array.isArray(payload?.agentIds)
        ? payload.agentIds
            .map((value) => String(value ?? "").trim())
            .filter(Boolean)
        : [];
      if (!threadId || agentIds.length === 0) {
        return { error: "missing wait payload", ok: false as const };
      }
      const timeoutMsRaw = Number(payload?.timeoutMs ?? 30_000);
      const timeoutMs =
        Number.isFinite(timeoutMsRaw) && timeoutMsRaw > 0
          ? timeoutMsRaw
          : 30_000;
      const statuses = await waitForManagedAgents(
        threadId,
        agentIds,
        timeoutMs
      );
      return {
        ok: true as const,
        statuses,
        timedOut: Object.keys(statuses).length < agentIds.length,
      };
    }
  );

  ipcMain.handle(
    "agent:resume",
    async (event, payload: { threadId?: string; agentId?: string }) => {
      const threadId = String(payload?.threadId ?? "").trim();
      const agentId = String(payload?.agentId ?? "").trim();
      if (!threadId || !agentId) {
        return { error: "missing resume payload", ok: false as const };
      }
      const workspaceRoot = senderWorkspaceRoot(event);
      const settings = getSettings();
      const options = resolveManagedAgentLoopOptions(
        settings,
        workspaceRoot,
        getWorkspaceLspManagerForWebContents(event.sender),
        event.sender.id
      );
      if (!options) {
        return { error: "no-model", ok: false as const };
      }
      options.deferredToolState = getDeferredToolState(threadId);
      options.onDeferredToolStateChange = (state) =>
        saveDeferredToolState(threadId, state);
      options.contextCompactState = getContextCompactState(threadId);
      options.onContextCompactStateChange = (state) =>
        saveContextCompactState(threadId, state);
      options.toolResultReplacementState =
        getToolResultReplacementState(threadId);
      options.onToolResultReplacementStateChange = (state) =>
        saveToolResultReplacementState(threadId, state);
      const send = (
        evt: import("../../agent/managedSubagents.js").ManagedAgentUiEvent
      ) => event.sender.send("mai-coder:chat", evt);
      const result = await resumeManagedAgent({
        agentId,
        emit: send,
        options,
        settings,
        threadId,
      });
      return result.ok
        ? { ok: true as const }
        : { error: result.error, ok: false as const };
    }
  );

  ipcMain.handle(
    "agent:close",
    (event, payload: { threadId?: string; agentId?: string }) => {
      const threadId = String(payload?.threadId ?? "").trim();
      const agentId = String(payload?.agentId ?? "").trim();
      if (!threadId || !agentId) {
        return { error: "missing close payload", ok: false as const };
      }
      const send = (
        evt: import("../../agent/managedSubagents.js").ManagedAgentUiEvent
      ) => event.sender.send("mai-coder:chat", evt);
      const result = closeManagedAgent({ agentId, emit: send, threadId });
      return result.ok
        ? { ok: true as const }
        : { error: result.error, ok: false as const };
    }
  );

  ipcMain.handle(
    "agent:userInputRespond",
    (
      _e,
      payload: { requestId?: string; answers?: Record<string, unknown> }
    ) => {
      const requestId = String(payload?.requestId ?? "");
      if (!requestId) {
        return { error: "missing requestId" as const, ok: false as const };
      }
      const ok = resolveRequestUserInput(requestId, {
        answers: payload?.answers,
      });
      return ok
        ? ({ ok: true as const } as const)
        : { error: "unknown request" as const, ok: false as const };
    }
  );

  ipcMain.handle(
    "agent:toolApprovalRespond",
    (_e, payload: { approvalId: string; approved: boolean }) => {
      const id = String(payload?.approvalId ?? "");
      if (!id) return { error: "missing id", ok: false as const };
      resolveToolApproval(toolApprovalWaiters, id, Boolean(payload.approved));
      return { ok: true as const };
    }
  );

  ipcMain.handle(
    "plan:toolQuestionRespond",
    (
      _e,
      payload: { requestId?: string; skipped?: boolean; answerText?: string }
    ) => {
      const requestId = String(payload?.requestId ?? "");
      if (!requestId)
        return { error: "missing requestId" as const, ok: false as const };
      const ok = resolvePlanQuestionTool(requestId, {
        answerText:
          typeof payload?.answerText === "string"
            ? payload.answerText
            : undefined,
        skipped: Boolean(payload?.skipped),
      });
      return ok
        ? ({ ok: true as const } as const)
        : { error: "unknown request" as const, ok: false as const };
    }
  );

  ipcMain.handle(
    "team:planApprovalRespond",
    (
      _e,
      payload: {
        proposalId?: string;
        approved?: boolean;
        feedbackText?: string;
      }
    ) => {
      const proposalId = String(payload?.proposalId ?? "");
      if (!proposalId)
        return { error: "missing proposalId" as const, ok: false as const };
      const ok = resolveTeamPlanApproval(proposalId, {
        approved: Boolean(payload?.approved),
        feedbackText:
          typeof payload?.feedbackText === "string"
            ? payload.feedbackText
            : undefined,
      });
      return ok
        ? ({ ok: true as const } as const)
        : { error: "unknown request" as const, ok: false as const };
    }
  );

  ipcMain.handle(
    "agent:mistakeLimitRespond",
    (
      _e,
      payload: {
        recoveryId?: string;
        action?: string;
        hint?: string;
      }
    ) => {
      const id = String(payload?.recoveryId ?? "");
      if (!id) return { error: "missing id" as const, ok: false as const };
      const act = String(payload?.action ?? "continue");
      let decision: MistakeLimitDecision;
      if (act === "stop") {
        decision = { action: "stop" };
      } else if (act === "hint") {
        const h = String(payload?.hint ?? "").trim();
        decision = h ? { action: "hint", userText: h } : { action: "continue" };
      } else {
        decision = { action: "continue" };
      }
      resolveMistakeLimitRecovery(mistakeLimitWaiters, id, decision);
      return { ok: true as const };
    }
  );

  ipcMain.handle("agent:keepLastTurn", (_e, threadId: string) => {
    const had = (agentRevertSnapshotsByThread.get(threadId)?.size ?? 0) > 0;
    agentRevertSnapshotsByThread.delete(threadId);
    removeThreadSnapshots(threadId);
    return { hadSnapshots: had, ok: true as const };
  });

  ipcMain.handle("agent:revertLastTurn", (event, threadId: string) => {
    const root = senderWorkspaceRoot(event);
    if (!root) {
      return { error: "no-workspace" as const, ok: false as const };
    }
    const snapshots = agentRevertSnapshotsByThread.get(threadId);
    if (!snapshots || snapshots.size === 0) {
      return { ok: true as const, reverted: 0 };
    }

    for (const [relPath, previousContent] of Array.from(
      snapshots.entries()
    ).reverse()) {
      const full = resolveWorkspacePath(relPath, root);
      if (previousContent === null) {
        if (fs.existsSync(full)) {
          fs.unlinkSync(full);
        }
        continue;
      }
      writeWorkspaceTextFilePreservingEncoding(full, previousContent);
    }

    const reverted = snapshots.size;
    agentRevertSnapshotsByThread.delete(threadId);
    removeThreadSnapshots(threadId);
    return { ok: true as const, reverted };
  });

  ipcMain.handle("agent:keepFile", (_e, threadId: string, relPath: string) => {
    const snapshots = agentRevertSnapshotsByThread.get(threadId);
    if (!snapshots) return { hadSnapshot: false, ok: true as const };
    const had = snapshots.has(relPath);
    snapshots.delete(relPath);
    if (snapshots.size === 0) {
      agentRevertSnapshotsByThread.delete(threadId);
      removeThreadSnapshots(threadId);
    } else {
      flushThreadSnapshots(threadId, snapshots);
    }
    return { hadSnapshot: had, ok: true as const };
  });

  ipcMain.handle("agent:hasSnapshots", (_e, threadId: string) => {
    const snapshots = agentRevertSnapshotsByThread.get(String(threadId ?? ""));
    if (!snapshots || snapshots.size === 0) {
      return { hasAny: false, ok: true as const, paths: [] as string[] };
    }
    return {
      hasAny: true,
      ok: true as const,
      paths: Array.from(snapshots.keys()),
    };
  });

  ipcMain.handle(
    "agent:getFileSnapshot",
    (_e, threadId: string, relPath: string) => {
      const snapshots = agentRevertSnapshotsByThread.get(
        String(threadId ?? "")
      );
      if (!snapshots || !snapshots.has(relPath)) {
        return { hasSnapshot: false as const, ok: true as const };
      }
      return {
        hasSnapshot: true as const,
        ok: true as const,
        previousContent: snapshots.get(relPath) ?? null,
      };
    }
  );

  ipcMain.handle(
    "agent:seedFileSnapshot",
    (
      _e,
      payload: {
        threadId?: string;
        relPath?: string;
        content?: string;
        diff?: string;
      }
    ) => {
      const threadId = String(payload?.threadId ?? "");
      const relPath = String(payload?.relPath ?? "");
      const diff = normalizePatchChunk(payload?.diff ?? "");
      const currentContent =
        typeof payload?.content === "string" ? payload.content : "";
      if (!threadId || !relPath || !diff) {
        return { error: "invalid-payload" as const, ok: false as const };
      }
      const reversed = reverseUnifiedPatch(diff);
      if (!reversed) {
        return { error: "reverse-failed" as const, ok: false as const };
      }
      const baseline = applyPatch(currentContent, reversed, { fuzzFactor: 3 });
      if (baseline === false) {
        return { error: "apply-failed" as const, ok: false as const };
      }
      const previousContent =
        /^new file mode\s/m.test(diff) || /^---\s+\/dev\/null$/m.test(diff)
          ? null
          : baseline;
      const snapshots =
        agentRevertSnapshotsByThread.get(threadId) ??
        new Map<string, string | null>();
      snapshots.set(relPath, previousContent);
      agentRevertSnapshotsByThread.set(threadId, snapshots);
      flushThreadSnapshots(threadId, snapshots);
      return {
        ok: true as const,
        previousLength: (previousContent ?? "").length,
        seeded: true as const,
      };
    }
  );

  ipcMain.handle(
    "agent:acceptFileHunk",
    (
      event,
      payload: { threadId?: string; relPath?: string; chunk?: string }
    ) => {
      const wr = senderWorkspaceRoot(event);
      const threadId = String(payload?.threadId ?? "");
      const relPath = String(payload?.relPath ?? "");
      const chunk = normalizePatchChunk(payload?.chunk ?? "");
      const snapshots = agentRevertSnapshotsByThread.get(threadId);
      if (
        !threadId ||
        !relPath ||
        !chunk ||
        !snapshots ||
        !snapshots.has(relPath)
      ) {
        return { error: "missing-snapshot" as const, ok: false as const };
      }
      if (!wr) {
        return { error: "no-workspace" as const, ok: false as const };
      }

      const previousContent = snapshots.get(relPath) ?? null;
      const baseline = previousContent ?? "";
      const nextBaseline = applyPatch(baseline, chunk, { fuzzFactor: 3 });
      if (nextBaseline === false) {
        return { error: "apply-failed" as const, ok: false as const };
      }

      const currentContent = readWorkspaceTextFileIfExists(relPath, wr);
      if (contentsEqual(nextBaseline, currentContent)) {
        snapshots.delete(relPath);
      } else {
        snapshots.set(relPath, nextBaseline);
      }
      if (snapshots.size === 0) {
        agentRevertSnapshotsByThread.delete(threadId);
        removeThreadSnapshots(threadId);
      } else {
        flushThreadSnapshots(threadId, snapshots);
      }
      return { cleared: !snapshots.has(relPath), ok: true as const };
    }
  );

  ipcMain.handle(
    "agent:revertFileHunk",
    (
      event,
      payload: { threadId?: string; relPath?: string; chunk?: string }
    ) => {
      const wr = senderWorkspaceRoot(event);
      const threadId = String(payload?.threadId ?? "");
      const relPath = String(payload?.relPath ?? "");
      const chunk = normalizePatchChunk(payload?.chunk ?? "");
      const snapshots = agentRevertSnapshotsByThread.get(threadId);
      if (
        !threadId ||
        !relPath ||
        !chunk ||
        !snapshots ||
        !snapshots.has(relPath)
      ) {
        return { error: "missing-snapshot" as const, ok: false as const };
      }
      if (!wr) {
        return { error: "no-workspace" as const, ok: false as const };
      }

      const reversed = reverseUnifiedPatch(chunk);
      if (!reversed) {
        return { error: "reverse-failed" as const, ok: false as const };
      }

      const previousContent = snapshots.get(relPath) ?? null;
      const currentContent = readWorkspaceTextFileIfExists(relPath, wr);
      const currentText = currentContent ?? "";
      const reverted = applyPatch(currentText, reversed, { fuzzFactor: 3 });
      if (reverted === false) {
        return { error: "apply-failed" as const, ok: false as const };
      }

      const full = resolveWorkspacePath(relPath, wr);
      if (previousContent === null && reverted === "") {
        if (fs.existsSync(full)) {
          fs.unlinkSync(full);
        }
      } else {
        writeWorkspaceTextFilePreservingEncoding(full, reverted);
      }

      const nextContent = readWorkspaceTextFileIfExists(relPath, wr);
      if (contentsEqual(previousContent, nextContent)) {
        snapshots.delete(relPath);
      }
      if (snapshots.size === 0) {
        agentRevertSnapshotsByThread.delete(threadId);
        removeThreadSnapshots(threadId);
      } else {
        flushThreadSnapshots(threadId, snapshots);
      }
      return { cleared: !snapshots.has(relPath), ok: true as const };
    }
  );

  ipcMain.handle(
    "agent:revertFile",
    (event, threadId: string, relPath: string) => {
      const root = senderWorkspaceRoot(event);
      if (!root) {
        return { error: "no-workspace" as const, ok: false as const };
      }
      const snapshots = agentRevertSnapshotsByThread.get(threadId);
      if (!snapshots || !snapshots.has(relPath)) {
        return { ok: true as const, reverted: false };
      }
      const previousContent = snapshots.get(relPath)!;
      const full = resolveWorkspacePath(relPath, root);
      if (previousContent === null) {
        if (fs.existsSync(full)) fs.unlinkSync(full);
      } else {
        writeWorkspaceTextFilePreservingEncoding(full, previousContent);
      }
      snapshots.delete(relPath);
      if (snapshots.size === 0) {
        agentRevertSnapshotsByThread.delete(threadId);
        removeThreadSnapshots(threadId);
      } else {
        flushThreadSnapshots(threadId, snapshots);
      }
      return { ok: true as const, reverted: true };
    }
  );

  ipcMain.handle(
    "plan:save",
    (event, payload: { filename: string; content: string }) => {
      try {
        const safe = String(payload.filename ?? "plan.md")
          .replace(/[<>:"/\\|?*]/g, "_")
          .slice(0, 120);
        const content = String(payload.content ?? "");
        const wsRoot = senderWorkspaceRoot(event);
        if (wsRoot) {
          const dir = path.join(wsRoot, ".mai", "plans");
          fs.mkdirSync(dir, { recursive: true });
          const full = path.join(dir, safe);
          fs.writeFileSync(full, content, "utf8");
          const relPath = path.join(".mai", "plans", safe).replace(/\\/g, "/");
          return { ok: true as const, path: full, relPath };
        }
        const dir = path.join(app.getPath("userData"), ".mai", "plans");
        fs.mkdirSync(dir, { recursive: true });
        const full = path.join(dir, safe);
        fs.writeFileSync(full, content, "utf8");
        return { ok: true as const, path: full };
      } catch (e) {
        return { error: String(e), ok: false as const };
      }
    }
  );

  ipcMain.handle(
    "plan:saveStructured",
    (
      _e,
      payload: {
        threadId: string;
        plan: import("../../threadStore.js").ThreadPlan;
      }
    ) => {
      try {
        savePlan(payload.threadId, payload.plan);
        return { ok: true as const };
      } catch (e) {
        return { error: String(e), ok: false as const };
      }
    }
  );

  ipcMain.handle("threads:getPlan", (_e, threadId: string) => {
    const t = getThread(threadId);
    if (!t) {
      return { ok: false as const };
    }
    return { ok: true as const, plan: t.plan ?? null };
  });

  /** 自动更新：检查更新 */
}
