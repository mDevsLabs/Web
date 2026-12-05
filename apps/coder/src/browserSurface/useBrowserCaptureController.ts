import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { TFunction } from "../i18n";
import {
  BROWSER_CAPTURE_DETAIL_VISIBLE_KEY,
  BROWSER_CAPTURE_DOCK_DEFAULT_HEIGHT,
  BROWSER_CAPTURE_DOCK_EXPANDED_KEY,
  BROWSER_CAPTURE_DOCK_HEIGHT_KEY,
  BROWSER_CAPTURE_DOCK_MAX_HEIGHT,
  BROWSER_CAPTURE_DOCK_MIN_HEIGHT,
  BROWSER_CAPTURE_DOCK_TAB_KEY,
  BROWSER_CAPTURE_REQUEST_PAGE_SIZE,
  type BrowserCaptureAnalysisRecordUi,
  type BrowserCaptureDetailTab,
  type BrowserCaptureExportAction,
  type BrowserCaptureHookEventUi,
  type BrowserCaptureMethodFilter,
  type BrowserCapturePanelTab,
  type BrowserCaptureProxyBusy,
  type BrowserCaptureProxyStatusUi,
  type BrowserCaptureRequestDetailUi,
  type BrowserCaptureRequestSummaryUi,
  type BrowserCaptureResourceFilter,
  type BrowserCaptureSessionSummaryUi,
  type BrowserCaptureSourceFilter,
  type BrowserCaptureStatusFilter,
  type BrowserCaptureStorageSnapshotUi,
  type BrowserCaptureUiState,
  type BrowserTab,
  browserCaptureBuildAgentDraft,
  browserCaptureBuildCurl,
  browserCaptureBuildHarExport,
  browserCaptureBuildJsonExport,
  browserCaptureDownloadTextFile,
  browserCaptureExportFileName,
  browserCaptureFormatBody,
  clampBrowserCaptureDockHeight,
  mergeBrowserCaptureRequestSummaries,
  normalizeBrowserCaptureList,
  normalizeBrowserCaptureProxyStatus,
  normalizeBrowserCaptureRequestDetail,
  normalizeBrowserCaptureRequestDetails,
  normalizeBrowserCaptureUiState,
} from "./index";

export function useBrowserCaptureController({
  shell,
  t,
  tabs,
}: {
  shell: ReturnType<typeof import("../app/appShellContexts").useAppShellChromeCore>["shell"];
  t: TFunction;
  tabs: BrowserTab[];
}) {
    const [captureState, setCaptureState] =
      useState<BrowserCaptureUiState | null>(null);
    const [captureBusy, setCaptureBusy] = useState<
      "start" | "stop" | "clear" | null
    >(null);
    const [captureError, setCaptureError] = useState<string | null>(null);
    const [capturePanelExpanded, setCapturePanelExpanded] = useState(() => {
      try {
        const stored = window.localStorage.getItem(
          BROWSER_CAPTURE_DOCK_EXPANDED_KEY
        );
        return stored == null ? false : stored !== "0";
      } catch {
        return false;
      }
    });
    const [captureDockHeight, setCaptureDockHeight] = useState(() => {
      try {
        return clampBrowserCaptureDockHeight(
          Number(window.localStorage.getItem(BROWSER_CAPTURE_DOCK_HEIGHT_KEY))
        );
      } catch {
        return BROWSER_CAPTURE_DOCK_DEFAULT_HEIGHT;
      }
    });
    const [capturePanelTab, setCapturePanelTab] =
      useState<BrowserCapturePanelTab>(() => {
        try {
          const stored = window.localStorage.getItem(
            BROWSER_CAPTURE_DOCK_TAB_KEY
          );
          return stored === "devices" ||
            stored === "hooks" ||
            stored === "storage"
            ? (stored as BrowserCapturePanelTab)
            : "requests";
        } catch {
          return "requests";
        }
      });
    const [captureQuery, setCaptureQuery] = useState("");
    const [captureStatusFilter, setCaptureStatusFilter] =
      useState<BrowserCaptureStatusFilter>("all");
    const [captureSourceFilter, setCaptureSourceFilter] =
      useState<BrowserCaptureSourceFilter>("all");
    const [captureMethodFilter, setCaptureMethodFilter] =
      useState<BrowserCaptureMethodFilter>("all");
    const [captureResourceFilter, setCaptureResourceFilter] =
      useState<BrowserCaptureResourceFilter>("all");
    const [captureRequests, setCaptureRequests] = useState<
      BrowserCaptureRequestSummaryUi[]
    >([]);
    const [captureRequestTotal, setCaptureRequestTotal] = useState(0);
    const [captureListBusy, setCaptureListBusy] = useState(false);
    const [captureListError, setCaptureListError] = useState<string | null>(
      null
    );
    const captureRequestsRef = useRef<BrowserCaptureRequestSummaryUi[]>([]);
    const captureListRequestSeqRef = useRef(0);
    const [selectedCaptureRequestIds, setSelectedCaptureRequestIds] = useState<
      Set<string>
    >(() => new Set());
    const [selectedCaptureRequestId, setSelectedCaptureRequestId] = useState<
      string | null
    >(null);
    const [selectedCaptureRequest, setSelectedCaptureRequest] =
      useState<BrowserCaptureRequestDetailUi | null>(null);
    const [selectedCaptureBusy, setSelectedCaptureBusy] = useState(false);
    const [captureDetailTab, setCaptureDetailTab] =
      useState<BrowserCaptureDetailTab>("headers");
    const [captureExportBusy, setCaptureExportBusy] =
      useState<BrowserCaptureExportAction | null>(null);
    const [captureExportError, setCaptureExportError] = useState<string | null>(
      null
    );
    const [copiedCaptureField, setCopiedCaptureField] = useState<string | null>(
      null
    );
    const copiedCaptureFieldTimerRef = useRef<number | null>(null);
    const captureSelectAllRef = useRef<HTMLInputElement | null>(null);
    const [captureProxyStatus, setCaptureProxyStatus] =
      useState<BrowserCaptureProxyStatusUi | null>(null);
    const [captureProxyBusy, setCaptureProxyBusy] =
      useState<BrowserCaptureProxyBusy | null>(null);
    const [captureProxyError, setCaptureProxyError] = useState<string | null>(
      null
    );
    const [captureDetailVisible, setCaptureDetailVisible] = useState<boolean>(
      () => {
        try {
          const stored = window.localStorage.getItem(
            BROWSER_CAPTURE_DETAIL_VISIBLE_KEY
          );
          return stored == null ? true : stored !== "0";
        } catch {
          return true;
        }
      }
    );
    const [captureExportMenuOpen, setCaptureExportMenuOpen] = useState(false);
    const captureExportMenuRef = useRef<HTMLDivElement | null>(null);
    const [captureHookEvents, setCaptureHookEvents] = useState<
      BrowserCaptureHookEventUi[]
    >([]);
    const [captureHookEventTotal, setCaptureHookEventTotal] = useState(0);
    const [captureHookCategoryFilter, setCaptureHookCategoryFilter] =
      useState<string>("all");
    const [captureHookQuery, setCaptureHookQuery] = useState("");
    const [captureStorageSnapshots, setCaptureStorageSnapshots] = useState<
      BrowserCaptureStorageSnapshotUi[]
    >([]);
    const [captureStorageActiveHost, setCaptureStorageActiveHost] = useState<
      string | null
    >(null);
    const [captureSessionsList, setCaptureSessionsList] = useState<
      BrowserCaptureSessionSummaryUi[]
    >([]);
    const [captureSessionsMenuOpen, setCaptureSessionsMenuOpen] =
      useState(false);
    const [captureSessionsSaveName, setCaptureSessionsSaveName] = useState("");
    const [captureSessionsBusy, setCaptureSessionsBusy] = useState<
      "save" | "load" | "delete" | null
    >(null);
    const captureSessionsMenuRef = useRef<HTMLDivElement | null>(null);
    const [captureAnalyzeMenuOpen, setCaptureAnalyzeMenuOpen] = useState(false);
    const [captureAnalyzeBusy, setCaptureAnalyzeBusy] = useState(false);
    const captureAnalyzeMenuRef = useRef<HTMLDivElement | null>(null);
    const [captureRecentAnalyses, setCaptureRecentAnalyses] = useState<
      BrowserCaptureAnalysisRecordUi[]
    >([]);
    const captureIsActive = captureState?.capturing === true;

    const refreshBrowserCaptureState = useCallback(async () => {
      if (!shell) {
        return;
      }
      try {
        const payload = (await shell.invoke("browserCapture:getState")) as {
          ok?: boolean;
          state?: unknown;
        };
        if (payload?.ok) {
          setCaptureState(normalizeBrowserCaptureUiState(payload.state));
          setCaptureError(null);
        }
      } catch (error) {
        setCaptureError(error instanceof Error ? error.message : String(error));
      }
    }, [shell]);

    const runBrowserCaptureAction = useCallback(
      async (action: "start" | "stop" | "clear") => {
        if (!shell || captureBusy) {
          return;
        }
        setCaptureBusy(action);
        setCaptureError(null);
        try {
          const channel =
            action === "start"
              ? "browserCapture:start"
              : action === "stop"
                ? "browserCapture:stop"
                : "browserCapture:clear";
          const payload = (await shell.invoke(
            channel,
            action === "start" ? { clear: true } : undefined
          )) as {
            ok?: boolean;
            state?: unknown;
            error?: unknown;
          };
          if (!payload?.ok) {
            throw new Error(
              String(payload?.error ?? t("app.browserCaptureFailed"))
            );
          }
          setCaptureState(normalizeBrowserCaptureUiState(payload.state));
          if (action === "start") {
            setCapturePanelExpanded(true);
          }
          if (action === "clear" || action === "start") {
            captureListRequestSeqRef.current += 1;
            captureRequestsRef.current = [];
            setCaptureRequests([]);
            setCaptureRequestTotal(0);
            setCaptureListBusy(false);
            setSelectedCaptureRequestIds(new Set());
            setSelectedCaptureRequestId(null);
            setSelectedCaptureRequest(null);
            setCaptureExportError(null);
          }
        } catch (error) {
          setCaptureError(
            error instanceof Error ? error.message : String(error)
          );
        } finally {
          setCaptureBusy(null);
        }
      },
      [captureBusy, shell, t]
    );

    const refreshBrowserCaptureProxyStatus = useCallback(async () => {
      if (!shell) {
        return;
      }
      try {
        // First refresh server-side hints (CA installed, system proxy enabled).
        await shell.invoke("browserCapture:proxyCaRefresh").catch(() => {
          /* refresh hints best-effort */
        });
        const payload = (await shell.invoke("browserCapture:proxyStatus")) as {
          ok?: boolean;
          status?: unknown;
          error?: unknown;
        };
        if (!payload?.ok) {
          throw new Error(
            String(payload?.error ?? t("app.browserCaptureProxyFailed"))
          );
        }
        setCaptureProxyStatus(
          normalizeBrowserCaptureProxyStatus(payload.status)
        );
        setCaptureProxyError(null);
      } catch (error) {
        setCaptureProxyError(
          error instanceof Error ? error.message : String(error)
        );
      }
    }, [shell, t]);

    const runBrowserCaptureProxyAction = useCallback(
      async (action: "start" | "stop", options?: { systemProxy?: boolean }) => {
        if (!shell || captureProxyBusy || captureBusy) {
          return;
        }
        setCaptureProxyBusy(action);
        setCaptureProxyError(null);
        try {
          if (action === "start" && !captureIsActive) {
            const capturePayload = (await shell.invoke("browserCapture:start", {
              clear: false,
            })) as {
              ok?: boolean;
              state?: unknown;
              error?: unknown;
            };
            if (!capturePayload?.ok) {
              throw new Error(
                String(capturePayload?.error ?? t("app.browserCaptureFailed"))
              );
            }
            setCaptureState(
              normalizeBrowserCaptureUiState(capturePayload.state)
            );
          }
          const payload = (await shell.invoke(
            action === "start"
              ? "browserCapture:proxyStart"
              : "browserCapture:proxyStop",
            action === "start"
              ? {
                  port: captureProxyStatus?.port ?? 8888,
                  systemProxy: options?.systemProxy === true,
                }
              : undefined
          )) as {
            ok?: boolean;
            status?: unknown;
            error?: unknown;
            systemProxyError?: string;
          };
          if (!payload?.ok) {
            throw new Error(
              String(payload?.error ?? t("app.browserCaptureProxyFailed"))
            );
          }
          setCaptureProxyStatus(
            normalizeBrowserCaptureProxyStatus(payload.status)
          );
          if (
            typeof payload.systemProxyError === "string" &&
            payload.systemProxyError
          ) {
            setCaptureProxyError(payload.systemProxyError);
          }
          setCapturePanelExpanded(true);
          await refreshBrowserCaptureState();
        } catch (error) {
          setCaptureProxyError(
            error instanceof Error ? error.message : String(error)
          );
        } finally {
          setCaptureProxyBusy(null);
        }
      },
      [
        captureBusy,
        captureIsActive,
        captureProxyBusy,
        captureProxyStatus?.port,
        refreshBrowserCaptureState,
        shell,
        t,
      ]
    );

    const toggleSystemProxy = useCallback(
      async (next: boolean) => {
        if (!shell || captureProxyBusy) {
          return;
        }
        setCaptureProxyBusy("refresh");
        setCaptureProxyError(null);
        try {
          const payload = (await shell.invoke(
            "browserCapture:proxySystemProxyToggle",
            { enable: next }
          )) as {
            ok?: boolean;
            status?: unknown;
            error?: unknown;
          };
          if (!payload?.ok) {
            throw new Error(
              String(payload?.error ?? t("app.browserCaptureProxyFailed"))
            );
          }
          if (payload.status) {
            setCaptureProxyStatus(
              normalizeBrowserCaptureProxyStatus(payload.status)
            );
          }
        } catch (error) {
          setCaptureProxyError(
            error instanceof Error ? error.message : String(error)
          );
        } finally {
          setCaptureProxyBusy(null);
        }
      },
      [captureProxyBusy, shell, t]
    );

    const installBrowserCaptureProxyCa = useCallback(
      async (uninstall = false, scope: "user" | "machine" = "user") => {
        if (!shell || captureProxyBusy) {
          return;
        }
        const confirmKey = uninstall
          ? "app.browserCaptureCaUninstallConfirm"
          : scope === "machine"
            ? "app.browserCaptureCaInstallMachineConfirm"
            : "app.browserCaptureCaInstallConfirm";
        const fallbackMsg = uninstall
          ? "Remove the mAI Coder capture root certificate from the trust store?"
          : scope === "machine"
            ? "Install the mAI Coder capture root CA system-wide? This requires administrator rights."
            : "Install the mAI Coder capture root CA into your user trust store? Windows/macOS will ask you to confirm.";
        const message = (() => {
          const localized = t(confirmKey);
          return localized && localized !== confirmKey
            ? localized
            : fallbackMsg;
        })();
        if (
          typeof window !== "undefined" &&
          typeof window.confirm === "function"
        ) {
          if (!window.confirm(message)) {
            return;
          }
        }
        setCaptureProxyBusy("ca");
        setCaptureProxyError(null);
        try {
          const channel = uninstall
            ? "browserCapture:proxyCaUninstall"
            : "browserCapture:proxyCaInstall";
          const payload = (await shell.invoke(channel, { scope })) as {
            ok?: boolean;
            installed?: boolean;
            error?: unknown;
          };
          if (!payload?.ok) {
            throw new Error(
              String(payload?.error ?? t("app.browserCaptureProxyCaFailed"))
            );
          }
          await refreshBrowserCaptureProxyStatus();
        } catch (error) {
          setCaptureProxyError(
            error instanceof Error ? error.message : String(error)
          );
        } finally {
          setCaptureProxyBusy(null);
        }
      },
      [captureProxyBusy, refreshBrowserCaptureProxyStatus, shell, t]
    );

    const copyBrowserCaptureProxySnippet = useCallback(
      async (kind: "curl" | "wget" | "python" | "node" | "env") => {
        if (!shell) {
          return;
        }
        try {
          const payload = (await shell.invoke(
            "browserCapture:proxyCopySnippet",
            { kind }
          )) as {
            ok?: boolean;
            snippet?: string;
            error?: unknown;
          };
          if (!payload?.ok) {
            throw new Error(String(payload?.error ?? "copy failed"));
          }
          setCopiedCaptureField(`snippet:${kind}`);
          if (copiedCaptureFieldTimerRef.current != null) {
            window.clearTimeout(copiedCaptureFieldTimerRef.current);
          }
          copiedCaptureFieldTimerRef.current = window.setTimeout(() => {
            setCopiedCaptureField(null);
            copiedCaptureFieldTimerRef.current = null;
          }, 1400);
        } catch (error) {
          setCaptureProxyError(
            error instanceof Error ? error.message : String(error)
          );
        }
      },
      [shell]
    );

    const exportBrowserCaptureProxyCa = useCallback(async () => {
      if (!shell || captureProxyBusy) {
        return;
      }
      setCaptureProxyBusy("ca");
      setCaptureProxyError(null);
      try {
        const payload = (await shell.invoke(
          "browserCapture:proxyExportCa"
        )) as {
          ok?: boolean;
          ca?: unknown;
          error?: unknown;
        };
        if (!payload?.ok || !payload.ca || typeof payload.ca !== "object") {
          throw new Error(
            String(payload?.error ?? t("app.browserCaptureProxyCaFailed"))
          );
        }
        const ca = payload.ca as Record<string, unknown>;
        const pem = typeof ca.pem === "string" ? ca.pem : "";
        if (!pem) {
          throw new Error(t("app.browserCaptureProxyCaFailed"));
        }
        browserCaptureDownloadTextFile(
          typeof ca.fileName === "string" && ca.fileName
            ? ca.fileName
            : "mai-coder-capture-ca.pem",
          typeof ca.mimeType === "string" && ca.mimeType
            ? ca.mimeType
            : "application/x-pem-file",
          pem
        );
        setCopiedCaptureField("ca");
        if (copiedCaptureFieldTimerRef.current != null) {
          window.clearTimeout(copiedCaptureFieldTimerRef.current);
        }
        copiedCaptureFieldTimerRef.current = window.setTimeout(() => {
          setCopiedCaptureField(null);
          copiedCaptureFieldTimerRef.current = null;
        }, 1400);
        await refreshBrowserCaptureProxyStatus();
      } catch (error) {
        setCaptureProxyError(
          error instanceof Error ? error.message : String(error)
        );
      } finally {
        setCaptureProxyBusy(null);
      }
    }, [captureProxyBusy, refreshBrowserCaptureProxyStatus, shell, t]);

    const handleHookEventsForTab = useCallback(
      (tabId: string, events: unknown[]) => {
        if (!shell || !events.length) {
          return;
        }
        void shell
          .invoke("browserCapture:hookIngest", { events, tabId })
          .catch(() => {
            /* ignore */
          });
      },
      [shell]
    );

    const handleStorageSnapshotForTab = useCallback(
      (tabId: string, snapshot: unknown) => {
        if (!shell || !snapshot || typeof snapshot !== "object") {
          return;
        }
        void shell
          .invoke("browserCapture:storageIngest", { snapshot, tabId })
          .catch(() => {
            /* ignore */
          });
      },
      [shell]
    );

    const refreshBrowserCaptureSessions = useCallback(async () => {
      if (!shell) {
        return;
      }
      try {
        const payload = (await shell.invoke("browserCapture:sessionsList")) as {
          ok?: boolean;
          sessions?: unknown[];
        };
        if (payload?.ok && Array.isArray(payload.sessions)) {
          setCaptureSessionsList(
            payload.sessions
              .filter((row): row is Record<string, unknown> =>
                Boolean(row && typeof row === "object")
              )
              .map(
                (row): BrowserCaptureSessionSummaryUi => ({
                  createdAt: Number(row.createdAt) || 0,
                  hookEventCount: Number(row.hookEventCount) || 0,
                  id: String(row.id ?? ""),
                  name: typeof row.name === "string" ? row.name : "(untitled)",
                  note: typeof row.note === "string" ? row.note : null,
                  requestCount: Number(row.requestCount) || 0,
                  storageHostCount: Number(row.storageHostCount) || 0,
                  updatedAt: Number(row.updatedAt) || 0,
                })
              )
          );
        }
      } catch {
        /* ignore */
      }
    }, [shell]);

    const saveBrowserCaptureSession = useCallback(async () => {
      if (!shell || captureSessionsBusy) {
        return;
      }
      setCaptureSessionsBusy("save");
      try {
        const fallbackName = `Capture ${new Date().toLocaleString()}`;
        const name = captureSessionsSaveName.trim() || fallbackName;
        const payload = (await shell.invoke("browserCapture:sessionsSave", {
          name,
        })) as { ok?: boolean; error?: unknown };
        if (payload?.ok) {
          setCaptureSessionsSaveName("");
          await refreshBrowserCaptureSessions();
        }
      } catch {
        /* ignore */
      } finally {
        setCaptureSessionsBusy(null);
      }
    }, [
      captureSessionsBusy,
      captureSessionsSaveName,
      refreshBrowserCaptureSessions,
      shell,
    ]);

    const loadBrowserCaptureSession = useCallback(
      async (id: string) => {
        if (!shell || captureSessionsBusy) {
          return;
        }
        setCaptureSessionsBusy("load");
        try {
          const payload = (await shell.invoke("browserCapture:sessionsLoad", {
            id,
          })) as { ok?: boolean; state?: unknown };
          if (payload?.ok) {
            if (payload.state) {
              setCaptureState(normalizeBrowserCaptureUiState(payload.state));
            }
            setCaptureSessionsMenuOpen(false);
            setCapturePanelExpanded(true);
          }
        } catch {
          /* ignore */
        } finally {
          setCaptureSessionsBusy(null);
        }
      },
      [captureSessionsBusy, shell]
    );

    const deleteBrowserCaptureSession = useCallback(
      async (id: string) => {
        if (!shell || captureSessionsBusy) {
          return;
        }
        setCaptureSessionsBusy("delete");
        try {
          await shell.invoke("browserCapture:sessionsDelete", { id });
          await refreshBrowserCaptureSessions();
        } catch {
          /* ignore */
        } finally {
          setCaptureSessionsBusy(null);
        }
      },
      [captureSessionsBusy, refreshBrowserCaptureSessions, shell]
    );

    const refreshBrowserCaptureStorage = useCallback(async () => {
      if (!shell) {
        return;
      }
      try {
        const payload = (await shell.invoke("browserCapture:storageList")) as {
          ok?: boolean;
          snapshots?: unknown[];
        };
        if (payload?.ok && Array.isArray(payload.snapshots)) {
          const next = payload.snapshots.map(
            (raw): BrowserCaptureStorageSnapshotUi => {
              const obj =
                raw && typeof raw === "object"
                  ? (raw as Record<string, unknown>)
                  : {};
              const localEntries = Array.isArray(obj.localStorage)
                ? (obj.localStorage as Record<string, unknown>[])
                : [];
              const sessionEntries = Array.isArray(obj.sessionStorage)
                ? (obj.sessionStorage as Record<string, unknown>[])
                : [];
              return {
                cookies: typeof obj.cookies === "string" ? obj.cookies : "",
                host: typeof obj.host === "string" ? obj.host : "",
                id:
                  typeof obj.id === "string"
                    ? obj.id
                    : `storage:${Math.random()}`,
                localStorage: localEntries
                  .filter((e) => e && typeof e === "object")
                  .map((e) => ({
                    key: typeof e.key === "string" ? e.key : "",
                    value: typeof e.value === "string" ? e.value : "",
                  })),
                sessionStorage: sessionEntries
                  .filter((e) => e && typeof e === "object")
                  .map((e) => ({
                    key: typeof e.key === "string" ? e.key : "",
                    value: typeof e.value === "string" ? e.value : "",
                  })),
                tabId: typeof obj.tabId === "string" ? obj.tabId : null,
                ts: typeof obj.ts === "number" ? obj.ts : 0,
                url: typeof obj.url === "string" ? obj.url : "",
              };
            }
          );
          setCaptureStorageSnapshots(next);
          if (
            next.length > 0 &&
            (!captureStorageActiveHost ||
              !next.some((entry) => entry.host === captureStorageActiveHost))
          ) {
            setCaptureStorageActiveHost(next[0].host);
          } else if (next.length === 0) {
            setCaptureStorageActiveHost(null);
          }
        }
      } catch {
        /* ignore */
      }
    }, [captureStorageActiveHost, shell]);

    const refreshBrowserCaptureHookEvents = useCallback(async () => {
      if (!shell) {
        return;
      }
      try {
        const payload = (await shell.invoke("browserCapture:hookList", {
          category: captureHookCategoryFilter,
          limit: 200,
          offset: 0,
          query: captureHookQuery.trim() || undefined,
        })) as { ok?: boolean; result?: { items?: unknown[]; total?: number } };
        if (payload?.ok && payload.result) {
          const items = Array.isArray(payload.result.items)
            ? payload.result.items
            : [];
          setCaptureHookEvents(
            items.map((raw): BrowserCaptureHookEventUi => {
              const obj =
                raw && typeof raw === "object"
                  ? (raw as Record<string, unknown>)
                  : {};
              return {
                args: typeof obj.args === "string" ? obj.args : "",
                category:
                  typeof obj.category === "string" ? obj.category : "unknown",
                id:
                  typeof obj.id === "string" ? obj.id : `hook-${Math.random()}`,
                label: typeof obj.label === "string" ? obj.label : "event",
                result: typeof obj.result === "string" ? obj.result : null,
                seq: typeof obj.seq === "number" ? obj.seq : 0,
                stack: typeof obj.stack === "string" ? obj.stack : "",
                tabId: typeof obj.tabId === "string" ? obj.tabId : null,
                ts: typeof obj.ts === "number" ? obj.ts : 0,
                url: typeof obj.url === "string" ? obj.url : "",
              };
            })
          );
          setCaptureHookEventTotal(
            typeof payload.result.total === "number"
              ? payload.result.total
              : items.length
          );
        }
      } catch {
        /* swallow */
      }
    }, [captureHookCategoryFilter, captureHookQuery, shell]);

    const refreshBrowserCaptureRequests = useCallback(
      async (mode: "replace" | "append" = "replace") => {
        if (!shell) {
          return;
        }
        const append = mode === "append";
        const requestSeq = ++captureListRequestSeqRef.current;
        const offset = append ? captureRequestsRef.current.length : 0;
        setCaptureListBusy(true);
        setCaptureListError(null);
        try {
          const payload = (await shell.invoke("browserCapture:listRequests", {
            limit: BROWSER_CAPTURE_REQUEST_PAGE_SIZE,
            method:
              captureMethodFilter === "all" ? undefined : captureMethodFilter,
            offset,
            query: captureQuery,
            resourceType:
              captureResourceFilter === "all"
                ? undefined
                : captureResourceFilter,
            source:
              captureSourceFilter === "all" ? undefined : captureSourceFilter,
            statusGroup:
              captureStatusFilter === "all" ? undefined : captureStatusFilter,
          })) as { ok?: boolean; result?: unknown; error?: unknown };
          if (!payload?.ok) {
            throw new Error(
              String(payload?.error ?? t("app.browserCaptureListFailed"))
            );
          }
          const list = normalizeBrowserCaptureList(payload.result);
          if (requestSeq !== captureListRequestSeqRef.current) {
            return;
          }
          const nextItems = append
            ? mergeBrowserCaptureRequestSummaries(
                captureRequestsRef.current,
                list.items
              )
            : list.items;
          captureRequestsRef.current = nextItems;
          setCaptureRequests(nextItems);
          setCaptureRequestTotal(list.total);
          setSelectedCaptureRequestIds((prev) => {
            if (prev.size <= 0) {
              return prev;
            }
            const visibleIds = new Set(nextItems.map((item) => item.id));
            const next = new Set(
              Array.from(prev).filter((id) => visibleIds.has(id))
            );
            return next.size === prev.size ? prev : next;
          });
          setSelectedCaptureRequestId((prev) => {
            if (prev && nextItems.some((item) => item.id === prev)) {
              return prev;
            }
            return nextItems[0]?.id ?? null;
          });
        } catch (error) {
          if (requestSeq === captureListRequestSeqRef.current) {
            setCaptureListError(
              error instanceof Error ? error.message : String(error)
            );
          }
        } finally {
          if (requestSeq === captureListRequestSeqRef.current) {
            setCaptureListBusy(false);
          }
        }
      },
      [
        captureMethodFilter,
        captureQuery,
        captureResourceFilter,
        captureSourceFilter,
        captureStatusFilter,
        shell,
        t,
      ]
    );

    const loadBrowserCaptureRequest = useCallback(
      async (requestId: string) => {
        if (!shell || !requestId) {
          setSelectedCaptureRequest(null);
          return;
        }
        setSelectedCaptureBusy(true);
        try {
          const payload = (await shell.invoke("browserCapture:getRequest", {
            requestId,
          })) as {
            ok?: boolean;
            request?: unknown;
            error?: unknown;
          };
          if (!payload?.ok) {
            throw new Error(
              String(payload?.error ?? t("app.browserCaptureRequestNotFound"))
            );
          }
          setSelectedCaptureRequest(
            normalizeBrowserCaptureRequestDetail(payload.request)
          );
        } catch {
          setSelectedCaptureRequest(null);
        } finally {
          setSelectedCaptureBusy(false);
        }
      },
      [shell, t]
    );


    useEffect(() => {
      void refreshBrowserCaptureState();
      const timer = window.setInterval(
        () => {
          void refreshBrowserCaptureState();
        },
        captureState?.capturing ? 1200 : 4000
      );
      return () => {
        window.clearInterval(timer);
      };
    }, [captureState?.capturing, refreshBrowserCaptureState]);

    useEffect(() => {
      // Initial refresh on mount; afterwards only poll while the proxy is running.
      // When the proxy is not running there's nothing whose state can usefully change
      // at a sub-minute granularity (CA trust + system proxy flags), and frequent
      // `certutil`/`reg query` spawns on Windows have caused user-visible churn —
      // so we either back off significantly or skip the timer entirely.
      void refreshBrowserCaptureProxyStatus();
      if (!captureProxyStatus?.running) {
        return;
      }
      const timer = window.setInterval(() => {
        void refreshBrowserCaptureProxyStatus();
      }, 15_000);
      return () => {
        window.clearInterval(timer);
      };
    }, [captureProxyStatus?.running, refreshBrowserCaptureProxyStatus]);

    useEffect(() => {
      try {
        window.localStorage.setItem(
          BROWSER_CAPTURE_DOCK_EXPANDED_KEY,
          capturePanelExpanded ? "1" : "0"
        );
      } catch {
        /* ignore */
      }
    }, [capturePanelExpanded]);

    useEffect(() => {
      try {
        window.localStorage.setItem(
          BROWSER_CAPTURE_DOCK_HEIGHT_KEY,
          String(captureDockHeight)
        );
      } catch {
        /* ignore */
      }
    }, [captureDockHeight]);

    useEffect(() => {
      try {
        window.localStorage.setItem(
          BROWSER_CAPTURE_DOCK_TAB_KEY,
          capturePanelTab
        );
      } catch {
        /* ignore */
      }
    }, [capturePanelTab]);

    useEffect(() => {
      try {
        window.localStorage.setItem(
          BROWSER_CAPTURE_DETAIL_VISIBLE_KEY,
          captureDetailVisible ? "1" : "0"
        );
      } catch {
        /* ignore */
      }
    }, [captureDetailVisible]);

    useEffect(() => {
      if (!captureExportMenuOpen) {
        return;
      }
      const handle = (event: MouseEvent) => {
        const node = captureExportMenuRef.current;
        if (
          node &&
          event.target instanceof Node &&
          !node.contains(event.target)
        ) {
          setCaptureExportMenuOpen(false);
        }
      };
      const handleKey = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          setCaptureExportMenuOpen(false);
        }
      };
      window.addEventListener("mousedown", handle);
      window.addEventListener("keydown", handleKey);
      return () => {
        window.removeEventListener("mousedown", handle);
        window.removeEventListener("keydown", handleKey);
      };
    }, [captureExportMenuOpen]);

    useEffect(() => {
      if (!captureSessionsMenuOpen) {
        return;
      }
      const handle = (event: MouseEvent) => {
        const node = captureSessionsMenuRef.current;
        if (
          node &&
          event.target instanceof Node &&
          !node.contains(event.target)
        ) {
          setCaptureSessionsMenuOpen(false);
        }
      };
      const handleKey = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          setCaptureSessionsMenuOpen(false);
        }
      };
      window.addEventListener("mousedown", handle);
      window.addEventListener("keydown", handleKey);
      return () => {
        window.removeEventListener("mousedown", handle);
        window.removeEventListener("keydown", handleKey);
      };
    }, [captureSessionsMenuOpen]);

    useEffect(() => {
      if (!captureAnalyzeMenuOpen) {
        return;
      }
      const handle = (event: MouseEvent) => {
        const node = captureAnalyzeMenuRef.current;
        if (
          node &&
          event.target instanceof Node &&
          !node.contains(event.target)
        ) {
          setCaptureAnalyzeMenuOpen(false);
        }
      };
      const handleKey = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          setCaptureAnalyzeMenuOpen(false);
        }
      };
      window.addEventListener("mousedown", handle);
      window.addEventListener("keydown", handleKey);
      return () => {
        window.removeEventListener("mousedown", handle);
        window.removeEventListener("keydown", handleKey);
      };
    }, [captureAnalyzeMenuOpen]);

    useEffect(
      () => () => {
        if (copiedCaptureFieldTimerRef.current != null) {
          window.clearTimeout(copiedCaptureFieldTimerRef.current);
        }
      },
      []
    );

    useEffect(() => {
      if (!capturePanelExpanded || capturePanelTab !== "requests") {
        return;
      }
      const timer = window.setTimeout(
        () => {
          void refreshBrowserCaptureRequests();
        },
        captureQuery.trim() ? 180 : 0
      );
      return () => {
        window.clearTimeout(timer);
      };
    }, [
      capturePanelExpanded,
      capturePanelTab,
      captureQuery,
      captureState?.pendingRequestCount,
      captureState?.requestCount,
      refreshBrowserCaptureRequests,
    ]);

    useEffect(() => {
      if (!capturePanelExpanded || capturePanelTab !== "storage") {
        return;
      }
      void refreshBrowserCaptureStorage();
      const interval = window.setInterval(() => {
        void refreshBrowserCaptureStorage();
      }, 3000);
      return () => {
        window.clearInterval(interval);
      };
    }, [
      capturePanelExpanded,
      capturePanelTab,
      captureState?.storageHostCount,
      refreshBrowserCaptureStorage,
    ]);

    useEffect(() => {
      if (!capturePanelExpanded || capturePanelTab !== "hooks") {
        return;
      }
      const timer = window.setTimeout(
        () => {
          void refreshBrowserCaptureHookEvents();
        },
        captureHookQuery.trim() ? 180 : 0
      );
      const interval = window.setInterval(() => {
        void refreshBrowserCaptureHookEvents();
      }, 1500);
      return () => {
        window.clearTimeout(timer);
        window.clearInterval(interval);
      };
    }, [
      capturePanelExpanded,
      capturePanelTab,
      captureHookQuery,
      captureHookCategoryFilter,
      captureState?.hookEventCount,
      refreshBrowserCaptureHookEvents,
    ]);

    useEffect(() => {
      if (!selectedCaptureRequestId) {
        setSelectedCaptureRequest(null);
        return;
      }
      void loadBrowserCaptureRequest(selectedCaptureRequestId);
    }, [loadBrowserCaptureRequest, selectedCaptureRequestId]);


    const copyCaptureText = useCallback(
      async (field: string, text: string) => {
        const value = String(text ?? "").trim();
        if (!value) {
          return;
        }
        let copied = false;
        try {
          const payload = (await shell?.invoke("clipboard:writeText", value)) as
            | { ok?: boolean }
            | undefined;
          copied = payload?.ok === true;
        } catch {
          /* fall back to browser clipboard */
        }
        if (!copied) {
          try {
            await navigator.clipboard.writeText(value);
            copied = true;
          } catch {
            /* clipboard can be unavailable in restricted webview contexts */
          }
        }
        if (!copied) {
          return;
        }
        setCopiedCaptureField(field);
        if (copiedCaptureFieldTimerRef.current != null) {
          window.clearTimeout(copiedCaptureFieldTimerRef.current);
        }
        copiedCaptureFieldTimerRef.current = window.setTimeout(() => {
          setCopiedCaptureField(null);
          copiedCaptureFieldTimerRef.current = null;
        }, 1200);
      },
      [shell]
    );

    const loadBrowserCaptureExportRequests = useCallback(async (): Promise<{
      requests: BrowserCaptureRequestDetailUi[];
      scope: Record<string, unknown>;
    }> => {
      if (!shell) {
        return { requests: [], scope: {} };
      }
      const requestIds = Array.from(selectedCaptureRequestIds);
      const scope =
        requestIds.length > 0
          ? { requestIds }
          : {
              method:
                captureMethodFilter === "all" ? undefined : captureMethodFilter,
              query: captureQuery.trim(),
              resourceType:
                captureResourceFilter === "all"
                  ? undefined
                  : captureResourceFilter,
              source:
                captureSourceFilter === "all" ? undefined : captureSourceFilter,
              statusGroup:
                captureStatusFilter === "all" ? undefined : captureStatusFilter,
            };
      const payload = (await shell.invoke("browserCapture:exportRequests", {
        ...scope,
        limit: 500,
        offset: 0,
      })) as { ok?: boolean; requests?: unknown; error?: unknown };
      if (!payload?.ok) {
        throw new Error(
          String(payload?.error ?? t("app.browserCaptureExportFailed"))
        );
      }
      return {
        requests: normalizeBrowserCaptureRequestDetails(payload.requests),
        scope,
      };
    }, [
      captureMethodFilter,
      captureQuery,
      captureResourceFilter,
      captureSourceFilter,
      captureStatusFilter,
      selectedCaptureRequestIds,
      shell,
      t,
    ]);

    const copyBrowserCaptureCurl = useCallback(async () => {
      if (captureExportBusy) {
        return;
      }
      setCaptureExportBusy("curl");
      setCaptureExportError(null);
      try {
        const { requests } = await loadBrowserCaptureExportRequests();
        if (requests.length <= 0) {
          throw new Error(t("app.browserCaptureNoExportableRequests"));
        }
        await copyCaptureText(
          "curl",
          requests.map(browserCaptureBuildCurl).join("\n\n")
        );
      } catch (error) {
        setCaptureExportError(
          error instanceof Error ? error.message : String(error)
        );
      } finally {
        setCaptureExportBusy(null);
      }
    }, [
      captureExportBusy,
      copyCaptureText,
      loadBrowserCaptureExportRequests,
      t,
    ]);

    const exportBrowserCaptureRequests = useCallback(
      async (format: "json" | "har") => {
        if (captureExportBusy) {
          return;
        }
        setCaptureExportBusy(format);
        setCaptureExportError(null);
        try {
          const { requests, scope } = await loadBrowserCaptureExportRequests();
          if (requests.length <= 0) {
            throw new Error(t("app.browserCaptureNoExportableRequests"));
          }
          const text =
            format === "har"
              ? browserCaptureBuildHarExport(requests)
              : browserCaptureBuildJsonExport(requests, scope);
          browserCaptureDownloadTextFile(
            browserCaptureExportFileName(format),
            format === "har" ? "application/har+json" : "application/json",
            text
          );
        } catch (error) {
          setCaptureExportError(
            error instanceof Error ? error.message : String(error)
          );
        } finally {
          setCaptureExportBusy(null);
        }
      },
      [captureExportBusy, loadBrowserCaptureExportRequests, t]
    );

    const sendBrowserCaptureToAgentDraft = useCallback(async () => {
      if (captureExportBusy || !shell) {
        return;
      }
      setCaptureExportBusy("agent");
      setCaptureExportError(null);
      try {
        const { requests } = await loadBrowserCaptureExportRequests();
        if (requests.length <= 0) {
          throw new Error(t("app.browserCaptureNoExportableRequests"));
        }
        const scopeLabel =
          selectedCaptureRequestIds.size > 0
            ? t("app.browserCaptureSelectedCount", {
                count: String(selectedCaptureRequestIds.size),
              })
            : t("app.browserCaptureFilteredCount", {
                count: String(captureRequestTotal),
              });
        const text = browserCaptureBuildAgentDraft(requests, scopeLabel, t);
        const payload = (await shell.invoke("composer:appendDraft", {
          text,
        })) as { ok?: boolean; error?: unknown };
        if (!payload?.ok) {
          throw new Error(
            String(payload?.error ?? t("app.browserCaptureSendFailed"))
          );
        }
        setCopiedCaptureField("agent");
        if (copiedCaptureFieldTimerRef.current != null) {
          window.clearTimeout(copiedCaptureFieldTimerRef.current);
        }
        copiedCaptureFieldTimerRef.current = window.setTimeout(() => {
          setCopiedCaptureField(null);
          copiedCaptureFieldTimerRef.current = null;
        }, 1200);
      } catch (error) {
        setCaptureExportError(
          error instanceof Error ? error.message : String(error)
        );
      } finally {
        setCaptureExportBusy(null);
      }
    }, [
      captureExportBusy,
      captureRequestTotal,
      loadBrowserCaptureExportRequests,
      selectedCaptureRequestIds,
      shell,
      t,
    ]);

    const analyzeBrowserCapture = useCallback(
      async (
        mode:
          | "auto"
          | "api-reverse"
          | "security-audit"
          | "performance"
          | "crypto-reverse"
      ) => {
        if (!shell || captureAnalyzeBusy) {
          return;
        }
        setCaptureAnalyzeBusy(true);
        setCaptureExportError(null);
        try {
          const requestIds =
            selectedCaptureRequestIds.size > 0
              ? Array.from(selectedCaptureRequestIds)
              : undefined;
          const payload = (await shell.invoke("browserCapture:analyze", {
            deliver: true,
            mode,
            requestIds,
          })) as {
            ok?: boolean;
            error?: unknown;
          };
          if (!payload?.ok) {
            throw new Error(
              String(payload?.error ?? t("app.browserCaptureSendFailed"))
            );
          }
          setCaptureAnalyzeMenuOpen(false);
          setCopiedCaptureField(`analyze:${mode}`);
          if (copiedCaptureFieldTimerRef.current != null) {
            window.clearTimeout(copiedCaptureFieldTimerRef.current);
          }
          copiedCaptureFieldTimerRef.current = window.setTimeout(() => {
            setCopiedCaptureField(null);
            copiedCaptureFieldTimerRef.current = null;
          }, 1400);
          // Give the dispatch handler a beat to register the new thread, then refresh.
          window.setTimeout(() => {
            void refreshBrowserCaptureAnalyses();
          }, 600);
        } catch (error) {
          setCaptureExportError(
            error instanceof Error ? error.message : String(error)
          );
        } finally {
          setCaptureAnalyzeBusy(false);
        }
      },
      [captureAnalyzeBusy, selectedCaptureRequestIds, shell, t]
    );

    const refreshBrowserCaptureAnalyses = useCallback(async () => {
      if (!shell) {
        return;
      }
      try {
        const payload = (await shell.invoke("browserCapture:analysisList")) as {
          ok?: boolean;
          entries?: unknown[];
        };
        if (payload?.ok && Array.isArray(payload.entries)) {
          setCaptureRecentAnalyses(
            payload.entries
              .filter((row): row is Record<string, unknown> =>
                Boolean(row && typeof row === "object")
              )
              .map(
                (row): BrowserCaptureAnalysisRecordUi => ({
                  createdAt: Number(row.createdAt) || 0,
                  id: String(row.id ?? ""),
                  mode: typeof row.mode === "string" ? row.mode : "auto",
                  sourceUrl:
                    typeof row.sourceUrl === "string" ? row.sourceUrl : "",
                  threadId: String(row.threadId ?? ""),
                  title:
                    typeof row.title === "string"
                      ? row.title
                      : "Capture analysis",
                })
              )
          );
        }
      } catch {
        /* ignore */
      }
    }, [shell]);

    useEffect(() => {
      void refreshBrowserCaptureAnalyses();
    }, [refreshBrowserCaptureAnalyses]);

    const openCaptureAnalysisThread = useCallback(
      async (record: BrowserCaptureAnalysisRecordUi) => {
        if (!shell || !record.threadId) return;
        try {
          await shell.invoke("threads:select", record.threadId).catch(() => {});
          // Dispatch a window event so App.tsx (which owns currentId) can pick it up too.
          window.dispatchEvent(
            new CustomEvent("mai-coder:focusThread", {
              detail: { threadId: record.threadId },
            })
          );
        } catch {
          /* ignore */
        }
      },
      [shell]
    );

    const removeCaptureAnalysisRecord = useCallback(
      async (id: string) => {
        if (!shell || !id) return;
        try {
          await shell.invoke("browserCapture:analysisRemove", { id });
          await refreshBrowserCaptureAnalyses();
        } catch {
          /* ignore */
        }
      },
      [refreshBrowserCaptureAnalyses, shell]
    );

    const toggleCaptureRequestSelected = useCallback(
      (requestId: string, selected: boolean) => {
        setSelectedCaptureRequestIds((prev) => {
          const next = new Set(prev);
          if (selected) {
            next.add(requestId);
          } else {
            next.delete(requestId);
          }
          return next;
        });
      },
      []
    );

    const toggleVisibleCaptureRequestsSelected = useCallback(() => {
      setSelectedCaptureRequestIds((prev) => {
        const visibleIds = captureRequests.map((request) => request.id);
        if (visibleIds.length <= 0) {
          return prev;
        }
        const allVisibleSelected = visibleIds.every((id) => prev.has(id));
        const next = new Set(prev);
        for (const id of visibleIds) {
          if (allVisibleSelected) {
            next.delete(id);
          } else {
            next.add(id);
          }
        }
        return next;
      });
    }, [captureRequests]);

    const handleCaptureDockResizePointerDown = useCallback(
      (event: ReactPointerEvent<HTMLDivElement>) => {
        event.preventDefault();
        setCapturePanelExpanded(true);
        const startY = event.clientY;
        const startHeight = captureDockHeight;
        const panel = event.currentTarget.closest(".ref-browser-panel");
        const panelHeight =
          panel instanceof HTMLElement
            ? panel.clientHeight
            : window.innerHeight;
        const maxHeight = Math.min(
          BROWSER_CAPTURE_DOCK_MAX_HEIGHT,
          Math.max(
            BROWSER_CAPTURE_DOCK_MIN_HEIGHT,
            Math.round(panelHeight * 0.62)
          )
        );
        const handlePointerMove = (moveEvent: PointerEvent) => {
          const delta = startY - moveEvent.clientY;
          setCaptureDockHeight(
            clampBrowserCaptureDockHeight(startHeight + delta, maxHeight)
          );
        };
        const handlePointerUp = () => {
          window.removeEventListener("pointermove", handlePointerMove);
          window.removeEventListener("pointerup", handlePointerUp);
          document.body.classList.remove("is-resizing-browser-capture-dock");
        };
        document.body.classList.add("is-resizing-browser-capture-dock");
        window.addEventListener("pointermove", handlePointerMove);
        window.addEventListener("pointerup", handlePointerUp);
      },
      [captureDockHeight]
    );


    const captureRequestCount = captureState?.requestCount ?? 0;
    const capturePendingCount = captureState?.pendingRequestCount ?? 0;
    const captureTotalCount = captureRequestCount + capturePendingCount;
    const captureAttachedTabCount =
      captureState?.tabs.filter((tab) => tab.attached).length ?? 0;
    const captureKnownTabCount = captureState?.tabs.length ?? 0;
    const captureHasAttachError = Boolean(
      captureState?.tabs.some((tab) => tab.lastError)
    );
    const captureProxyIsRunning = captureProxyStatus?.running === true;
    const captureProxyPrimaryAddress =
      captureProxyStatus?.primaryAddress || "127.0.0.1";
    const captureProxyPort = captureProxyStatus?.port ?? 8888;
    const captureProxyUrl =
      captureProxyStatus?.proxyUrl ||
      `http://${captureProxyPrimaryAddress}:${captureProxyPort}`;
    const captureProxyCaUrl =
      captureProxyStatus?.caDownloadUrl ||
      `${captureProxyUrl.replace(/\/$/, "")}/__async_capture/ca.pem`;
    const captureProxyStatusText = captureProxyError
      ? captureProxyError
      : captureProxyIsRunning
        ? t("app.browserCaptureProxyRunning")
        : t("app.browserCaptureProxyStopped");
    const captureProxyCaInstalled = captureProxyStatus?.caInstalled === true;
    const captureProxySystemEnabled =
      captureProxyStatus?.systemProxyEnabled === true;
    const selectedCaptureSummary =
      (selectedCaptureRequestId
        ? captureRequests.find(
            (request) => request.id === selectedCaptureRequestId
          )
        : null) ?? null;
    const selectedCaptureView =
      selectedCaptureRequest ?? selectedCaptureSummary;
    const captureListCaption = captureListError
      ? captureListError
      : captureListBusy
        ? t("app.browserCaptureLoadingRequests")
        : t("app.browserCaptureShowingRequests", {
            count: String(captureRequests.length),
            total: String(captureRequestTotal),
          });
    const visibleCaptureSelectedCount = captureRequests.reduce(
      (count, request) =>
        count + (selectedCaptureRequestIds.has(request.id) ? 1 : 0),
      0
    );
    const captureSelectAllChecked =
      captureRequests.length > 0 &&
      visibleCaptureSelectedCount === captureRequests.length;
    const captureSelectedCount = selectedCaptureRequestIds.size;
    const captureBulkScopeLabel =
      captureSelectedCount > 0
        ? t("app.browserCaptureSelectedCount", {
            count: String(captureSelectedCount),
          })
        : t("app.browserCaptureFilteredCount", {
            count: String(captureRequestTotal),
          });
    const captureBulkStatusText = captureExportError || captureBulkScopeLabel;
    const captureBulkActionsDisabled =
      Boolean(captureExportBusy) ||
      (captureSelectedCount <= 0 && captureRequestTotal <= 0);
    const captureCanLoadMore = captureRequests.length < captureRequestTotal;
    const captureRemainingRequestCount = Math.max(
      0,
      captureRequestTotal - captureRequests.length
    );
    const captureStatusFilters = useMemo<
      Array<{ key: BrowserCaptureStatusFilter; label: string }>
    >(
      () => [
        { key: "all", label: t("app.browserCaptureFilterAll") },
        { key: "pending", label: t("app.browserCaptureFilterPending") },
        { key: "2xx", label: "2xx" },
        { key: "3xx", label: "3xx" },
        { key: "4xx", label: "4xx" },
        { key: "5xx", label: "5xx" },
        { key: "error", label: t("app.browserCaptureFilterError") },
      ],
      [t]
    );
    const captureMethodFilters = useMemo<
      Array<{ key: BrowserCaptureMethodFilter; label: string }>
    >(
      () => [
        { key: "all", label: t("app.browserCaptureFilterAll") },
        { key: "GET", label: "GET" },
        { key: "POST", label: "POST" },
        { key: "PUT", label: "PUT" },
        { key: "PATCH", label: "PATCH" },
        { key: "DELETE", label: "DELETE" },
        { key: "OPTIONS", label: "OPTIONS" },
        { key: "OTHER", label: t("app.browserCaptureFilterOther") },
      ],
      [t]
    );
    const captureSourceFilters = useMemo<
      Array<{ key: BrowserCaptureSourceFilter; label: string }>
    >(
      () => [
        { key: "all", label: t("app.browserCaptureFilterAll") },
        { key: "browser", label: t("app.browserCaptureSourceBrowserShort") },
        { key: "proxy", label: t("app.browserCaptureSourceProxyShort") },
      ],
      [t]
    );
    const captureResourceFilters = useMemo<
      Array<{ key: BrowserCaptureResourceFilter; label: string }>
    >(
      () => [
        { key: "all", label: t("app.browserCaptureFilterAll") },
        { key: "document", label: t("app.browserCaptureResourceDocument") },
        { key: "xhr", label: "XHR" },
        { key: "fetch", label: "Fetch" },
        { key: "script", label: t("app.browserCaptureResourceScript") },
        { key: "stylesheet", label: t("app.browserCaptureResourceStylesheet") },
        { key: "image", label: t("app.browserCaptureResourceImage") },
        { key: "other", label: t("app.browserCaptureFilterOther") },
      ],
      [t]
    );
    const captureDetailTabs = useMemo<
      Array<{ key: BrowserCaptureDetailTab; label: string }>
    >(
      () => [
        { key: "headers", label: t("app.browserCaptureTabHeaders") },
        { key: "request", label: t("app.browserCaptureTabRequest") },
        { key: "response", label: t("app.browserCaptureTabResponse") },
      ],
      [t]
    );
    const capturePanelTabs = useMemo<
      Array<{ key: BrowserCapturePanelTab; label: string }>
    >(
      () => [
        { key: "requests", label: t("app.browserCaptureTabRequests") },
        { key: "hooks", label: t("app.browserCaptureTabHooks") },
        { key: "storage", label: t("app.browserCaptureTabStorage") },
        { key: "devices", label: t("app.browserCaptureTabDevices") },
      ],
      [t]
    );
    useEffect(() => {
      if (!captureSelectAllRef.current) {
        return;
      }
      captureSelectAllRef.current.indeterminate =
        visibleCaptureSelectedCount > 0 &&
        visibleCaptureSelectedCount < captureRequests.length;
    }, [captureRequests.length, visibleCaptureSelectedCount]);
    const handleCaptureRowKeyDown = useCallback(
      (event: ReactKeyboardEvent<HTMLDivElement>, requestId: string) => {
        if (event.key === "Enter") {
          event.preventDefault();
          setSelectedCaptureRequestId(requestId);
          return;
        }
        if (event.key === " ") {
          event.preventDefault();
          toggleCaptureRequestSelected(
            requestId,
            !selectedCaptureRequestIds.has(requestId)
          );
        }
      },
      [selectedCaptureRequestIds, toggleCaptureRequestSelected]
    );
    const captureDockBodyStyle = {
      "--ref-browser-capture-dock-height": `${captureDockHeight}px`,
    } as CSSProperties;
    const selectedRequestHeaderEntries = selectedCaptureRequest
      ? Object.entries(selectedCaptureRequest.requestHeaders).sort(
          ([left], [right]) => left.localeCompare(right)
        )
      : [];
    const selectedResponseHeaderEntries = selectedCaptureRequest
      ? Object.entries(selectedCaptureRequest.responseHeaders).sort(
          ([left], [right]) => left.localeCompare(right)
        )
      : [];
    const selectedRequestBodyText = selectedCaptureRequest
      ? browserCaptureFormatBody(selectedCaptureRequest.requestBody)
      : "";
    const selectedResponseBodyText = selectedCaptureRequest
      ? browserCaptureFormatBody(selectedCaptureRequest.responseBody)
      : "";
    const selectedResponseOmissionText =
      selectedCaptureRequest?.responseBodyOmittedReason
        ? t("app.browserCaptureResponseBodyOmitted", {
            reason: selectedCaptureRequest.responseBodyOmittedReason,
          })
        : "";


    const dockProps = {
              captureAttachedTabCount: captureAttachedTabCount,
              captureBusy: captureBusy,
              captureDockBodyStyle: captureDockBodyStyle,
              captureError: captureError,
              captureHasAttachError: captureHasAttachError,
              captureIsActive: captureIsActive,
              captureKnownTabCount: captureKnownTabCount,
              capturePanelExpanded: capturePanelExpanded,
              capturePanelTab: capturePanelTab,
              capturePanelTabs: capturePanelTabs,
              captureProxyBusy: captureProxyBusy,
              captureProxyError: captureProxyError,
              captureProxyIsRunning: captureProxyIsRunning,
              captureSessionsBusy: captureSessionsBusy,
              captureSessionsList: captureSessionsList,
              captureSessionsMenuOpen: captureSessionsMenuOpen,
              captureSessionsMenuRef: captureSessionsMenuRef,
              captureSessionsSaveName: captureSessionsSaveName,
              captureTotalCount: captureTotalCount,
              deleteBrowserCaptureSession: deleteBrowserCaptureSession,
              devicesTabProps: {
                captureBusy,
                captureProxyBusy,
                captureProxyCaInstalled,
                captureProxyCaUrl,
                captureProxyIsRunning,
                captureProxyPort,
                captureProxyPrimaryAddress,
                captureProxyStatusText,
                captureProxySystemEnabled,
                captureProxyUrl,
                copiedCaptureField,
                copyBrowserCaptureProxySnippet,
                copyCaptureText,
                exportBrowserCaptureProxyCa,
                installBrowserCaptureProxyCa,
                runBrowserCaptureProxyAction,
                setCapturePanelTab,
                setCaptureSourceFilter,
                shell,
                t,
                toggleSystemProxy,
              },
              handleCaptureDockResizePointerDown: handleCaptureDockResizePointerDown,
              hooksTabProps: {
                captureHookCategoryFilter,
                captureHookEventTotal,
                captureHookEvents,
                captureHookQuery,
                captureIsActive,
                copyCaptureText,
                setCaptureHookCategoryFilter,
                setCaptureHookQuery,
                t,
              },
              loadBrowserCaptureSession: loadBrowserCaptureSession,
              refreshBrowserCaptureSessions: refreshBrowserCaptureSessions,
              requestsTabProps: {
                analyzeBrowserCapture,
                captureAnalyzeBusy,
                captureAnalyzeMenuOpen,
                captureAnalyzeMenuRef,
                captureBulkActionsDisabled,
                captureBulkStatusText,
                captureBusy,
                captureCanLoadMore,
                captureDetailTab,
                captureDetailTabs,
                captureDetailVisible,
                captureExportBusy,
                captureExportError,
                captureExportMenuOpen,
                captureExportMenuRef,
                captureIsActive,
                captureListBusy,
                captureListCaption,
                captureMethodFilter,
                captureMethodFilters,
                captureProxyBusy,
                captureProxyIsRunning,
                captureQuery,
                captureRecentAnalyses,
                captureRemainingRequestCount,
                captureRequests,
                captureResourceFilter,
                captureResourceFilters,
                captureSelectAllChecked,
                captureSelectAllRef,
                captureSourceFilter,
                captureSourceFilters,
                captureStatusFilter,
                captureStatusFilters,
                copiedCaptureField,
                copyBrowserCaptureCurl,
                copyCaptureText,
                exportBrowserCaptureRequests,
                handleCaptureRowKeyDown,
                openCaptureAnalysisThread,
                refreshBrowserCaptureRequests,
                removeCaptureAnalysisRecord,
                runBrowserCaptureAction,
                runBrowserCaptureProxyAction,
                selectedCaptureBusy,
                selectedCaptureRequest,
                selectedCaptureRequestId,
                selectedCaptureRequestIds,
                selectedCaptureView,
                selectedRequestBodyText,
                selectedRequestHeaderEntries,
                selectedResponseBodyText,
                selectedResponseHeaderEntries,
                selectedResponseOmissionText,
                sendBrowserCaptureToAgentDraft,
                setCaptureAnalyzeMenuOpen,
                setCaptureDetailTab,
                setCaptureDetailVisible,
                setCaptureExportMenuOpen,
                setCaptureMethodFilter,
                setCaptureQuery,
                setCaptureResourceFilter,
                setCaptureSourceFilter,
                setCaptureStatusFilter,
                setSelectedCaptureRequestId,
                shell,
                t,
                toggleCaptureRequestSelected,
                toggleVisibleCaptureRequestsSelected,
              },
              runBrowserCaptureAction: runBrowserCaptureAction,
              runBrowserCaptureProxyAction: runBrowserCaptureProxyAction,
              saveBrowserCaptureSession: saveBrowserCaptureSession,
              setCaptureError: setCaptureError,
              setCapturePanelExpanded: setCapturePanelExpanded,
              setCapturePanelTab: setCapturePanelTab,
              setCaptureProxyError: setCaptureProxyError,
              setCaptureSessionsMenuOpen: setCaptureSessionsMenuOpen,
              setCaptureSessionsSaveName: setCaptureSessionsSaveName,
              storageTabProps: {
                captureIsActive,
                captureStorageActiveHost,
                captureStorageSnapshots,
                copyCaptureText,
                setCaptureStorageActiveHost,
                t,
              },
              t: t,
              tabsLength: tabs.length,
    };

    return {
      captureIsActive,
      capturePanelExpanded,
      captureState,
      captureTotalCount,
      dockProps,
      handleHookEventsForTab,
      handleStorageSnapshotForTab,
      setCapturePanelExpanded,
    };
}
