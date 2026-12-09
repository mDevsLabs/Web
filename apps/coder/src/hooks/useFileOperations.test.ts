// `onSaveFile` ne doit jamais faire croire à une sauvegarde réussie (BUG-L20).
//
// Le hook est monté pour de vrai dans jsdom : le retour de `fs:writeFile` est
// simulé, et l'on vérifie le message affiché comme l'état « modifié » de
// l'onglet, qui est la seule preuve visible que le fichier n'a pas été écrit.
import { act, createElement, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ShellLayoutMode } from "../app/shellLayoutStorage";
import type { EditorTab } from "../EditorTabBar";
import type { TFunction } from "../i18n";
import { useFileOperations } from "./useFileOperations";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const t = ((key: string, values?: Record<string, string>) =>
  values?.detail ? `${key}:${values.detail}` : key) as unknown as TFunction;

type SaveHarness = {
  runSave: () => Promise<void>;
  tabs: () => EditorTab[];
  unmount: () => void;
};

function mountHarness(
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>,
  onToast: (ok: boolean, text: string) => void
): SaveHarness {
  const latest: {
    save: (() => Promise<void>) | null;
    tabs: EditorTab[];
  } = { save: null, tabs: [] };

  function Probe() {
    const [openTabs, setOpenTabs] = useState<EditorTab[]>([
      { dirty: true, filePath: "src/a.ts", id: "tab:src/a.ts" },
    ]);
    const [filePath, setFilePath] = useState("src/a.ts");
    const [editorValue, setEditorValue] = useState("contenu");
    const [layoutMode, setLayoutMode] = useState<ShellLayoutMode>("editor");
    const [workspace, setWorkspace] = useState<string | null>("/ws");
    const [activeTabId, setActiveTabId] = useState<string | null>(
      "tab:src/a.ts"
    );
    const editorLoadRequestRef = useRef(0);
    const pendingEditorHighlightRangeRef = useRef<{
      start: number;
      end: number;
    } | null>(null);
    const editorTerminalCreateLockRef = useRef(false);

    const operations = useFileOperations({
      activeTabId,
      applyWorkspacePath: async () => {},
      clearWorkspaceConversationState: () => {},
      currentId: null,
      editorLoadRequestRef,
      editorTerminalCreateLockRef,
      editorValue,
      filePath,
      gitChangedPaths: [],
      gitStatusOk: true,
      layoutMode,
      openTabs,
      pendingEditorHighlightRangeRef,
      refreshGit: () => {},
      refreshThreads: () => {},
      setActiveEditorTerminalId: () => {},
      setActiveTabId,
      setEditorInlineDiffByPath: () => {},
      setEditorTerminalSessions: () => {},
      setEditorTerminalVisible: () => {},
      setEditorValue,
      setFilePath,
      setLayoutMode,
      setOpenTabs,
      setSaveToastKey: () => {},
      setSaveToastVisible: () => {},
      setTerminalMenuOpen: () => {},
      setWorkspace,
      setWorkspacePickerOpen: () => {},
      shell: { invoke } as never,
      showTransientToast: onToast,
      t,
      workspace,
    });

    latest.save = operations.onSaveFile;
    latest.tabs = openTabs;
    return null;
  }

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => {
    root.render(createElement(Probe));
  });

  return {
    runSave: async () => {
      await latest.save?.();
    },
    tabs: () => latest.tabs,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

let harness: SaveHarness | null = null;

afterEach(() => {
  harness?.unmount();
  harness = null;
});

describe("onSaveFile — échec d'écriture", () => {
  it("affiche l'erreur du handler et laisse l'onglet modifié", async () => {
    const invoke = vi.fn(async () => ({
      code: "EACCES",
      error: "Accès refusé : ce fichier n'autorise pas l'écriture. (EACCES)",
      ok: false,
    }));
    const toasts: Array<{ ok: boolean; text: string }> = [];
    harness = mountHarness(invoke, (ok, text) => toasts.push({ ok, text }));

    await act(async () => {
      await harness?.runSave();
    });

    expect(invoke).toHaveBeenCalledWith("fs:writeFile", "src/a.ts", "contenu");
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.ok).toBe(false);
    expect(toasts[0]?.text).toContain("app.saveFileFailed");
    expect(toasts[0]?.text).toContain("Accès refusé");
    // Rien n'a été écrit : l'onglet reste « modifié ».
    expect(harness.tabs()[0]?.dirty).toBe(true);
  });

  it("capture un rejet IPC résiduel et garde l'onglet modifié", async () => {
    const invoke = vi.fn(async () => {
      throw new Error("IPC indisponible");
    });
    const toasts: Array<{ ok: boolean; text: string }> = [];
    harness = mountHarness(invoke, (ok, text) => toasts.push({ ok, text }));

    await act(async () => {
      await harness?.runSave();
    });

    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.ok).toBe(false);
    expect(toasts[0]?.text).toContain("IPC indisponible");
    expect(harness.tabs()[0]?.dirty).toBe(true);
  });

  it("ne prétend pas sauvegarder quand le handler ne répond pas ok", async () => {
    const invoke = vi.fn(async () => null);
    const toasts: Array<{ ok: boolean; text: string }> = [];
    harness = mountHarness(invoke, (ok, text) => toasts.push({ ok, text }));

    await act(async () => {
      await harness?.runSave();
    });

    expect(toasts[0]?.text).toContain("app.saveFileFailedNoDetail");
    expect(harness.tabs()[0]?.dirty).toBe(true);
  });
});
