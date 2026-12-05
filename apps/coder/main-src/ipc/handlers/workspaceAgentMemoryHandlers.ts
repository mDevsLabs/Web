import * as fs from "node:fs";
import * as path from "node:path";
import { ipcMain } from "electron";
import {
  loadClaudeWorkspaceSkills,
  loadGlobalSkills,
} from "../../llm/agentMessagePrep.js";
import { ensureMemoryDirExists } from "../../memdir/memdir.js";
import { getAutoMemEntrypoint } from "../../memdir/paths.js";
import { scanMemoryFiles } from "../../memdir/memoryScan.js";
import { buildMemoryEntrypoint } from "../../services/extractMemories/extractMemories.js";
import {
  readWorkspaceAgentProjectSlice,
  type WorkspaceAgentProjectSlice,
  writeWorkspaceAgentProjectSlice,
} from "../../workspaceAgentStore.js";
import { resolveWorkspacePath } from "../../workspace.js";
import { senderWorkspaceRoot } from "../agentRuntime.js";

export function registerWorkspaceAgentMemoryHandlers(): void {
  ipcMain.handle("workspaceAgent:get", (event) => {
    const root = senderWorkspaceRoot(event);
    if (!root) {
      return {
        ok: true as const,
        slice: {
          rules: [],
          skills: [],
          subagents: [],
        } satisfies WorkspaceAgentProjectSlice,
      };
    }
    return { ok: true as const, slice: readWorkspaceAgentProjectSlice(root) };
  });

  ipcMain.handle(
    "workspaceAgent:set",
    (event, slice: WorkspaceAgentProjectSlice) => {
      const root = senderWorkspaceRoot(event);
      if (!root) {
        return { error: "no-workspace" as const, ok: false as const };
      }
      writeWorkspaceAgentProjectSlice(root, slice);
      return { ok: true as const };
    }
  );

  /** 把工作区 `.mai/` (ou legacy `.async/`) 整个移动到 `.mai.bak-<ts>/`，用于黑屏/启动异常时的应急恢复。
   *  保留备份而不直接删除，避免误删用户记忆/计划。 */
  ipcMain.handle("workspaceAgent:resetAsyncDir", (event) => {
    const root = senderWorkspaceRoot(event);
    if (!root) {
      return { error: "no-workspace" as const, ok: false as const };
    }
    // Préfère .mai, fallback legacy .async pour migration
    const maiDir = path.join(root, ".mai");
    const asyncDir = path.join(root, ".async");
    const dir = fs.existsSync(maiDir) ? maiDir : asyncDir;
    try {
      if (!fs.existsSync(dir)) {
        return { backupPath: null, ok: true as const };
      }
      const backupPath = path.join(root, `.mai.bak-${Date.now()}`);
      fs.renameSync(dir, backupPath);
      return { backupPath, ok: true as const };
    } catch (e) {
      return {
        error: (e as Error)?.message ?? "rename-failed",
        ok: false as const,
      };
    }
  });

  ipcMain.handle("workspace:listDiskSkills", (event) => {
    const root = senderWorkspaceRoot(event);
    if (!root) {
      return { ok: true as const, skills: [] };
    }
    const globalSkills = loadGlobalSkills();
    return {
      ok: true as const,
      skills: [...globalSkills, ...loadClaudeWorkspaceSkills(root)],
    };
  });

  /** 删除工作区内技能目录（`.cursor|claude|mai/skills/<slug>/` 整夹），参数为其中 `SKILL.md` 的相对路径 */
  ipcMain.handle(
    "workspace:deleteSkillFromDisk",
    (event, skillMdRel: string) => {
      const root = senderWorkspaceRoot(event);
      if (!root) {
        return { error: "no-workspace" as const, ok: false as const };
      }
      const norm = String(skillMdRel ?? "")
        .trim()
        .replace(/\\/g, "/");
      if (!norm.endsWith("/SKILL.md")) {
        return { error: "not-skill-file" as const, ok: false as const };
      }
      const dirRel = norm.slice(0, -"/SKILL.md".length).replace(/\/$/, "");
      const parts = dirRel.split("/").filter(Boolean);
      const rootSeg = parts[0];
      if (
        parts.length !== 3 ||
        parts[1] !== "skills" ||
        !rootSeg ||
        ![".cursor", ".claude", ".mai", ".async"].includes(rootSeg) ||
        !parts[2] ||
        parts[2].includes("..")
      ) {
        return { error: "invalid-path" as const, ok: false as const };
      }
      try {
        const dirFull = resolveWorkspacePath(dirRel, root);
        if (fs.existsSync(dirFull)) {
          fs.rmSync(dirFull, { force: true, recursive: true });
        }
        return { ok: true as const };
      } catch {
        return { error: "io-failed" as const, ok: false as const };
      }
    }
  );

  ipcMain.handle("workspace:memory:stats", async (event) => {
    const root = senderWorkspaceRoot(event);
    if (!root) {
      return { error: "no-workspace" as const, ok: false as const };
    }
    const memoryDir = await ensureMemoryDirExists(root);
    const entrypointPath = getAutoMemEntrypoint(root);
    const headers = memoryDir ? await scanMemoryFiles(memoryDir) : [];
    let entryCount = 0;
    let entrypointExists = false;
    if (
      entrypointPath &&
      fs.existsSync(entrypointPath) &&
      fs.statSync(entrypointPath).isFile()
    ) {
      entrypointExists = true;
      try {
        const raw = fs.readFileSync(entrypointPath, "utf8");
        entryCount = raw
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean).length;
      } catch {
        entryCount = 0;
      }
    }
    return {
      entryCount,
      entrypointExists,
      entrypointPath,
      memoryDir,
      ok: true as const,
      topicFiles: headers.length,
      workspaceRoot: root,
    };
  });

  ipcMain.handle("workspace:memory:rebuild", async (event) => {
    const root = senderWorkspaceRoot(event);
    if (!root) {
      return { error: "no-workspace" as const, ok: false as const };
    }
    const memoryDir = await ensureMemoryDirExists(root);
    const entrypointPath = getAutoMemEntrypoint(root);
    if (!memoryDir || !entrypointPath) {
      return { error: "memory-unavailable" as const, ok: false as const };
    }
    const headers = await scanMemoryFiles(memoryDir);
    await fs.promises.writeFile(
      entrypointPath,
      buildMemoryEntrypoint(headers),
      "utf8"
    );
    return {
      entrypointPath,
      memoryDir,
      ok: true as const,
      topicFiles: headers.length,
    };
  });
}
