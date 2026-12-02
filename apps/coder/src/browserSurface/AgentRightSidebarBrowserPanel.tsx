import { BrowserCaptureDock } from "./BrowserCaptureDock";
import {
  type FormEvent,
  memo,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { fingerprintSettingsToInjectPatch } from "../../main-src/browser/browserFingerprintNormalize.js";
import { isGoogleLoginUrl } from "../../main-src/browser/googleLoginHosts.js";
import { useAppShellChromeCore } from "../app/appShellContexts";
import { buildBrowserFingerprintStealthScript } from "../browserFingerprintStealth.js";
import { getBrowserHookScript } from "../browserHookScript.js";
import {
  BROWSER_SIDEBAR_CONFIG_SYNC_EVENT,
  type BrowserSidebarSettingsConfig,
  browserSidebarConfigSyncDetail,
  DEFAULT_BROWSER_SIDEBAR_CONFIG,
  normalizeBrowserSidebarConfig,
} from "../browserSidebarConfig";
import { IconCloseSmall, IconSettings } from "../icons";
import {
  type AgentRightSidebarView,
  type BrowserControlPayload,
  BrowserTabView,
  BrowserTabs,
  BrowserToolbar,
  type BrowserTab,
  createBrowserTab,
  RightSidebarTabs,
  normalizeBrowserTarget,
  notifyBrowserCommandResult,
} from "./index";
import { useBrowserCaptureController } from "./useBrowserCaptureController";
import { useWebviewAutomation } from "./useWebviewAutomation";

export const AgentRightSidebarBrowserPanel = memo(
  function AgentRightSidebarBrowserPanel({
    hasAgentPlanSidebarContent,
    closeSidebar,
    openView,
    onOpenBrowserSettings,
    pendingCommand,
    onCommandHandled,
    variant = "sidebar",
  }: {
    hasAgentPlanSidebarContent: boolean;
    closeSidebar: () => void;
    openView: (view: AgentRightSidebarView) => void;
    onOpenBrowserSettings: () => void;
    pendingCommand: BrowserControlPayload | null;
    onCommandHandled: (commandId: string) => void;
    variant?: "sidebar" | "window";
  }) {
    const { t, shell } = useAppShellChromeCore();
    const webviewsRef = useRef<Map<string, MaiShellWebviewElement>>(new Map());
    const addressInputRef = useRef<HTMLInputElement | null>(null);
    const defaultUserAgentRef = useRef("");

    const initialTab = useMemo(() => createBrowserTab(), []);
    const [tabs, setTabs] = useState<BrowserTab[]>([initialTab]);
    const [activeTabId, setActiveTabId] = useState<string>(initialTab.id);
    const tabsRef = useRef(tabs);
    tabsRef.current = tabs;
    const activeTabIdRef = useRef(activeTabId);
    activeTabIdRef.current = activeTabId;

    const [browserPartition, setBrowserPartition] = useState("");
    const [browserConfigReady, setBrowserConfigReady] = useState(false);
    const [browserConfig, setBrowserConfig] =
      useState<BrowserSidebarSettingsConfig>(DEFAULT_BROWSER_SIDEBAR_CONFIG);
    const [googleLoginNotice, setGoogleLoginNotice] = useState<
      { kind: "info"; url: string } | { kind: "error"; message: string } | null
    >(null);
    const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0];
    const browserHookScript = useMemo(() => getBrowserHookScript(), []);
    const [clearDataConfirmOpen, setClearDataConfirmOpen] = useState(false);
    const [clearDataBusy, setClearDataBusy] = useState(false);
    const [clearDataError, setClearDataError] = useState<string | null>(null);

    const {
      captureIsActive,
      captureTotalCount,
      dockProps,
      handleHookEventsForTab,
      handleStorageSnapshotForTab,
    } = useBrowserCaptureController({
      shell,
      t,
      tabs,
    });

    const {
      captureWebviewScreenshot,
      clickElementInWebview,
      inputTextInWebview,
      readPageFromWebview,
      waitForSelectorInWebview,
      waitForWebviewNode,
      waitForWebviewSettled,
    } = useWebviewAutomation({
      t,
      tabsRef,
      webviewsRef,
    });
    const applyBrowserConfigLocally = useCallback(
      (
        rawConfig: Partial<BrowserSidebarSettingsConfig>,
        defaultUserAgent?: string
      ) => {
        let nextConfig = DEFAULT_BROWSER_SIDEBAR_CONFIG;
        setBrowserConfig((prev) => {
          nextConfig = normalizeBrowserSidebarConfig(rawConfig, prev);
          return nextConfig;
        });
        if (typeof defaultUserAgent === "string") {
          defaultUserAgentRef.current = defaultUserAgent.trim();
        }
        const nextUserAgent =
          nextConfig.userAgent.trim() || defaultUserAgentRef.current;
        webviewsRef.current.forEach((node) => {
          if (nextUserAgent) {
            try {
              node.setUserAgent(nextUserAgent);
            } catch {
              /* ignore */
            }
          }
          try {
            node.reload();
          } catch {
            /* ignore */
          }
        });
        setTabs((prev) => prev.map((tab) => ({ ...tab, loadError: null })));
      },
      []
    );

    const clearBrowserData = useCallback(async () => {
      if (!shell || clearDataBusy) {
        return;
      }
      setClearDataBusy(true);
      setClearDataError(null);
      try {
        const payload = (await shell.invoke("browser:clearData")) as {
          ok?: boolean;
          error?: unknown;
        };
        if (!payload?.ok) {
          throw new Error(
            String(payload?.error ?? t("app.browserClearDataFailed"))
          );
        }
        setClearDataConfirmOpen(false);
        setTabs((prev) =>
          prev.map((tab) => ({
            ...tab,
            isLoading: true,
            loadError: null,
          }))
        );
        webviewsRef.current.forEach((node) => {
          try {
            node.reload();
          } catch {
            /* ignore */
          }
        });
      } catch (error) {
        setClearDataError(
          error instanceof Error ? error.message : String(error)
        );
      } finally {
        setClearDataBusy(false);
      }
    }, [clearDataBusy, shell, t]);

    useEffect(() => {
      let cancelled = false;
      if (!shell) {
        setBrowserPartition("async-agent-browser-fallback");
        setBrowserConfigReady(true);
        return () => {
          cancelled = true;
        };
      }
      void shell
        .invoke("browser:getConfig")
        .then((payload) => {
          if (cancelled) {
            return;
          }
          const response = payload as {
            ok?: boolean;
            partition?: string;
            config?: Partial<BrowserSidebarSettingsConfig>;
            defaultUserAgent?: string;
          };
          if (response.ok && response.partition) {
            const nextConfig = normalizeBrowserSidebarConfig(response.config);
            setBrowserPartition(response.partition);
            setBrowserConfig(nextConfig);
            defaultUserAgentRef.current = String(
              response.defaultUserAgent ?? ""
            ).trim();
          } else {
            setBrowserPartition("async-agent-browser-fallback");
          }
          setBrowserConfigReady(true);
        })
        .catch(() => {
          if (cancelled) {
            return;
          }
          setBrowserPartition("async-agent-browser-fallback");
          setBrowserConfigReady(true);
        });
      return () => {
        cancelled = true;
      };
    }, [shell]);

    const handleRegisterWebview = useCallback(
      (id: string, node: MaiShellWebviewElement | null) => {
        if (node) {
          webviewsRef.current.set(id, node);
          if (!defaultUserAgentRef.current) {
            try {
              defaultUserAgentRef.current = String(
                node.getUserAgent?.() ?? ""
              ).trim();
            } catch {
              /* ignore */
            }
          }
        } else {
          webviewsRef.current.delete(id);
        }
      },
      []
    );

    const handleTabNavigate = useCallback(
      (
        id: string,
        patch: { currentUrl: string; canGoBack: boolean; canGoForward: boolean }
      ) => {
        const addressFocused =
          typeof document !== "undefined" &&
          document.activeElement === addressInputRef.current;
        const keepDraft = id === activeTabIdRef.current && addressFocused;
        setTabs((prev) =>
          prev.map((tab) => {
            if (tab.id !== id) {
              return tab;
            }
            const resolvedUrl = patch.currentUrl || tab.currentUrl;
            return {
              ...tab,
              canGoBack: patch.canGoBack,
              canGoForward: patch.canGoForward,
              currentUrl: resolvedUrl,
              draftUrl: keepDraft ? tab.draftUrl : resolvedUrl,
              loadError: null,
            };
          })
        );
      },
      []
    );

    const handleTabTitle = useCallback((id: string, title: string) => {
      setTabs((prev) =>
        prev.map((tab) => (tab.id === id ? { ...tab, pageTitle: title } : tab))
      );
    }, []);

    const handleTabLoading = useCallback(
      (id: string, isLoading: boolean, currentUrl?: string) => {
        setTabs((prev) =>
          prev.map((tab) => {
            if (tab.id !== id) {
              return tab;
            }
            const next: BrowserTab = { ...tab, isLoading };
            if (isLoading) {
              next.loadError = null;
            } else if (currentUrl && currentUrl !== tab.currentUrl) {
              const addressFocused =
                typeof document !== "undefined" &&
                document.activeElement === addressInputRef.current;
              const keepDraft = id === activeTabIdRef.current && addressFocused;
              next.currentUrl = currentUrl;
              if (!keepDraft) {
                next.draftUrl = currentUrl;
              }
            }
            return next;
          })
        );
      },
      []
    );

    const handleTabFailLoad = useCallback(
      (id: string, error: { message: string; url: string }) => {
        setTabs((prev) =>
          prev.map((tab) => {
            if (tab.id !== id) {
              return tab;
            }
            return {
              ...tab,
              currentUrl: error.url || tab.currentUrl,
              isLoading: false,
              loadError: error,
            };
          })
        );
      },
      []
    );

    const showGoogleLoginExternalNotice = useCallback(
      (payload: { url?: string; error?: string | null }) => {
        const error = String(payload.error ?? "").trim();
        if (error) {
          setGoogleLoginNotice({ kind: "error", message: error });
          return;
        }
        const url = String(payload.url ?? "").trim();
        if (url) {
          setGoogleLoginNotice({ kind: "info", url });
        }
      },
      []
    );

    const redirectGoogleLoginToSystemBrowser = useCallback(
      async (rawUrl: string): Promise<boolean> => {
        const url = normalizeBrowserTarget(String(rawUrl ?? "").trim());
        if (!isGoogleLoginUrl(url)) {
          return false;
        }
        if (!shell?.invoke) {
          setGoogleLoginNotice({
            kind: "error",
            message: t("app.browserGoogleLoginExternalFailed"),
          });
          return true;
        }
        try {
          const payload = (await shell.invoke("shell:openExternalUrl", url)) as
            | { ok?: boolean; error?: string }
            | undefined;
          if (!payload || payload.ok === false) {
            setGoogleLoginNotice({
              kind: "error",
              message: String(
                payload?.error ?? t("app.browserGoogleLoginExternalFailed")
              ),
            });
            return true;
          }
          setGoogleLoginNotice({ kind: "info", url });
          return true;
        } catch (error) {
          setGoogleLoginNotice({
            kind: "error",
            message:
              error instanceof Error
                ? error.message
                : t("app.browserGoogleLoginExternalFailed"),
          });
          return true;
        }
      },
      [shell, t]
    );

    const openInNewTab = useCallback(
      (url: string) => {
        const trimmed = String(url ?? "").trim();
        if (!trimmed) {
          return;
        }
        void (async () => {
          if (await redirectGoogleLoginToSystemBrowser(trimmed)) {
            return;
          }
          const tab = createBrowserTab(trimmed);
          setTabs((prev) => [...prev, tab]);
          setActiveTabId(tab.id);
        })();
      },
      [redirectGoogleLoginToSystemBrowser]
    );

    const navigateTab = useCallback(
      (tabId: string, rawTarget: string) => {
        void (async () => {
          const nextUrl = normalizeBrowserTarget(rawTarget);
          if (await redirectGoogleLoginToSystemBrowser(nextUrl)) {
            setTabs((prev) =>
              prev.map((tab) =>
                tab.id === tabId
                  ? {
                      ...tab,
                      draftUrl: tab.currentUrl || tab.draftUrl,
                      isLoading: false,
                      loadError: null,
                    }
                  : tab
              )
            );
            return;
          }
          const prevTab =
            tabsRef.current.find((tab) => tab.id === tabId) ?? null;
          const sameAsRequested = prevTab?.requestedUrl === nextUrl;
          setActiveTabId(tabId);
          setTabs((prev) =>
            prev.map((tab) => {
              if (tab.id !== tabId) {
                return tab;
              }
              return {
                ...tab,
                canGoBack: false,
                canGoForward: false,
                currentUrl: nextUrl,
                draftUrl: nextUrl,
                isLoading: true,
                loadError: null,
                pageTitle: "",
                requestedUrl: nextUrl,
              };
            })
          );
          if (sameAsRequested) {
            webviewsRef.current.get(tabId)?.reload();
          }
        })();
      },
      [redirectGoogleLoginToSystemBrowser]
    );

    // Subscribe to main-process forwarded new-window events for webview contents.
    // Electron 12+ deprecated the 'new-window' event; the host (this webContents)
    // receives 'mai-coder:browserNewWindow' from web-contents-created hook in main.
    useEffect(() => {
      const subscribe = shell?.subscribeBrowserNewWindow;
      if (!subscribe) {
        return;
      }
      const unsubscribe = subscribe((payload) => {
        openInNewTab(String(payload?.url ?? ""));
      });
      return () => {
        unsubscribe?.();
      };
    }, [shell, openInNewTab]);

    useEffect(() => {
      const subscribe = shell?.subscribeGoogleLoginExternal;
      if (!subscribe) {
        return;
      }
      const unsubscribe = subscribe((payload) => {
        showGoogleLoginExternalNotice({
          error: payload?.error ?? null,
          url: String(payload?.url ?? ""),
        });
      });
      return () => {
        unsubscribe?.();
      };
    }, [shell, showGoogleLoginExternalNotice]);

    const addNewTab = useCallback(() => {
      const tab = createBrowserTab();
      setTabs((prev) => [...prev, tab]);
      setActiveTabId(tab.id);
      window.setTimeout(() => {
        addressInputRef.current?.focus();
        addressInputRef.current?.select();
      }, 50);
    }, []);

    const closeTab = useCallback((id: string) => {
      const prev = tabsRef.current;
      const closedIndex = prev.findIndex((tab) => tab.id === id);
      if (closedIndex < 0) {
        return;
      }
      webviewsRef.current.delete(id);
      if (prev.length <= 1) {
        const fresh = createBrowserTab();
        setTabs([fresh]);
        setActiveTabId(fresh.id);
        window.setTimeout(() => {
          addressInputRef.current?.focus();
          addressInputRef.current?.select();
        }, 50);
        return;
      }
      const nextTabs = prev.filter((tab) => tab.id !== id);
      setTabs(nextTabs);
      if (activeTabIdRef.current === id) {
        const nextActive = nextTabs[Math.min(closedIndex, nextTabs.length - 1)];
        setActiveTabId(nextActive.id);
      }
    }, []);

    const activateTab = useCallback((id: string) => {
      setActiveTabId(id);
    }, []);

    const activeWebview = () =>
      activeTab ? (webviewsRef.current.get(activeTab.id) ?? null) : null;

    const onAddressChange = useCallback(
      (value: string) => {
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === activeTabId ? { ...tab, draftUrl: value } : tab
          )
        );
      },
      [activeTabId]
    );

    const onAddressSubmit = useCallback(
      (event: FormEvent) => {
        event.preventDefault();
        if (!activeTab) {
          return;
        }
        addressInputRef.current?.blur();
        navigateTab(activeTabId, activeTab.draftUrl);
      },
      [activeTab, activeTabId, navigateTab]
    );

    const onAddressKeyDown = useCallback(
      (event: ReactKeyboardEvent<HTMLInputElement>) => {
        if (event.key === "Escape") {
          event.preventDefault();
          if (activeTab) {
            setTabs((prev) =>
              prev.map((tab) =>
                tab.id === activeTabId
                  ? { ...tab, draftUrl: tab.currentUrl }
                  : tab
              )
            );
          }
          event.currentTarget.blur();
        }
      },
      [activeTab, activeTabId]
    );

    useEffect(() => {
      const onKeyDown = (event: KeyboardEvent) => {
        const key = event.key.toLowerCase();
        const commandKey = event.ctrlKey || event.metaKey;
        if (commandKey && key === "l") {
          event.preventDefault();
          addressInputRef.current?.focus();
          addressInputRef.current?.select();
          return;
        }
        const target = event.target as HTMLElement | null;
        const editing =
          target instanceof HTMLElement &&
          (Boolean(target.closest("input, textarea, select")) ||
            target.isContentEditable);
        if (editing) {
          return;
        }
        if (commandKey && key === "t") {
          event.preventDefault();
          addNewTab();
          return;
        }
        if (commandKey && key === "w") {
          event.preventDefault();
          const id = activeTabIdRef.current;
          if (id) {
            closeTab(id);
          }
          return;
        }
        if ((commandKey && key === "r") || event.key === "F5") {
          event.preventDefault();
          const id = activeTabIdRef.current;
          if (!id) {
            return;
          }
          setTabs((prev) =>
            prev.map((tab) =>
              tab.id === id ? { ...tab, loadError: null } : tab
            )
          );
          webviewsRef.current.get(id)?.reload();
          return;
        }
        if (event.altKey && event.key === "ArrowLeft") {
          event.preventDefault();
          const node = webviewsRef.current.get(activeTabIdRef.current);
          if (node?.canGoBack()) {
            node.goBack();
          }
          return;
        }
        if (event.altKey && event.key === "ArrowRight") {
          event.preventDefault();
          const node = webviewsRef.current.get(activeTabIdRef.current);
          if (node?.canGoForward()) {
            node.goForward();
          }
        }
      };
      window.addEventListener("keydown", onKeyDown);
      return () => {
        window.removeEventListener("keydown", onKeyDown);
      };
    }, [addNewTab, closeTab]);

    useEffect(() => {
      const onSync = (event: Event) => {
        const detail = browserSidebarConfigSyncDetail(event);
        if (!detail) {
          return;
        }
        applyBrowserConfigLocally(detail.config, detail.defaultUserAgent);
      };
      window.addEventListener(BROWSER_SIDEBAR_CONFIG_SYNC_EVENT, onSync);
      return () => {
        window.removeEventListener(BROWSER_SIDEBAR_CONFIG_SYNC_EVENT, onSync);
      };
    }, [applyBrowserConfigLocally]);

    useEffect(() => {
      if (!shell) {
        return;
      }
      const payload = {
        activeTabId,
        guestBindings: tabs
          .map((tab) => {
            const node = webviewsRef.current.get(tab.id);
            if (!node?.getWebContentsId) {
              return null;
            }
            try {
              const webContentsId = Number(node.getWebContentsId());
              if (!Number.isInteger(webContentsId) || webContentsId <= 0) {
                return null;
              }
              return {
                tabId: tab.id,
                webContentsId,
              };
            } catch {
              return null;
            }
          })
          .filter(
            (binding): binding is { tabId: string; webContentsId: number } =>
              Boolean(binding)
          ),
        tabs: tabs.map((tab) => ({
          canGoBack: tab.canGoBack,
          canGoForward: tab.canGoForward,
          currentUrl: tab.currentUrl,
          id: tab.id,
          isLoading: tab.isLoading,
          loadError: tab.loadError,
          pageTitle: tab.pageTitle,
          requestedUrl: tab.requestedUrl,
        })),
        updatedAt: Date.now(),
      };
      const timer = window.setTimeout(() => {
        void shell.invoke("browser:syncState", payload).catch(() => {
          /* ignore */
        });
      }, 40);
      return () => {
        window.clearTimeout(timer);
      };
    }, [activeTabId, shell, tabs]);

    useEffect(() => {
      if (!pendingCommand) {
        return;
      }
      const command = pendingCommand;
      const finish = () => onCommandHandled(command.commandId);
      if (command.type === "navigate") {
        const activeId = activeTabIdRef.current;
        const hasActiveTab = Boolean(
          activeId && tabsRef.current.some((tab) => tab.id === activeId)
        );
        if (command.newTab || !hasActiveTab || !activeId) {
          openInNewTab(normalizeBrowserTarget(command.target));
        } else {
          navigateTab(activeId, command.target);
        }
        finish();
        return;
      }
      if (command.type === "applyConfig") {
        applyBrowserConfigLocally(command.config, command.defaultUserAgent);
        finish();
        return;
      }
      if (command.type === "closeSidebar") {
        finish();
        return;
      }
      void (async () => {
        const targetTabId =
          command.tabId &&
          tabsRef.current.some((tab) => tab.id === command.tabId)
            ? command.tabId
            : activeTabIdRef.current;
        if (!targetTabId) {
          if (
            command.type === "readPage" ||
            command.type === "screenshotPage" ||
            command.type === "clickElement" ||
            command.type === "inputText" ||
            command.type === "waitForSelector"
          ) {
            await notifyBrowserCommandResult(shell, {
              commandId: command.commandId,
              error: "No active browser tab is available.",
              ok: false,
            });
          }
          finish();
          return;
        }
        if (command.type === "closeTab") {
          closeTab(targetTabId);
          finish();
          return;
        }
        setActiveTabId(targetTabId);
        if (
          command.type === "readPage" ||
          command.type === "screenshotPage" ||
          command.type === "clickElement" ||
          command.type === "inputText" ||
          command.type === "waitForSelector"
        ) {
          try {
            const node = await waitForWebviewNode(targetTabId);
            if (command.waitForLoad !== false) {
              await waitForWebviewSettled(node, targetTabId);
            }
            if (command.type === "readPage") {
              const result = await readPageFromWebview(node, {
                includeHtml: command.includeHtml,
                maxChars: command.maxChars,
                selector: command.selector,
              });
              await notifyBrowserCommandResult(shell, {
                commandId: command.commandId,
                ok: true,
                result,
              });
            } else if (command.type === "clickElement") {
              const result = await clickElementInWebview(node, {
                selector: command.selector,
              });
              if (command.waitForLoad !== false) {
                await new Promise((resolve) => window.setTimeout(resolve, 60));
                await waitForWebviewSettled(node, targetTabId);
              }
              await notifyBrowserCommandResult(shell, {
                commandId: command.commandId,
                ok: true,
                result,
              });
            } else if (command.type === "inputText") {
              const result = await inputTextInWebview(node, {
                pressEnter: command.pressEnter,
                selector: command.selector,
                text: command.text,
              });
              if (command.waitForLoad !== false && command.pressEnter) {
                await new Promise((resolve) => window.setTimeout(resolve, 60));
                await waitForWebviewSettled(node, targetTabId);
              }
              await notifyBrowserCommandResult(shell, {
                commandId: command.commandId,
                ok: true,
                result,
              });
            } else if (command.type === "waitForSelector") {
              const result = await waitForSelectorInWebview(node, {
                selector: command.selector,
                timeoutMs: command.timeoutMs,
                visible: command.visible,
              });
              await notifyBrowserCommandResult(shell, {
                commandId: command.commandId,
                ok: true,
                result,
              });
            } else {
              const result = await captureWebviewScreenshot(node);
              await notifyBrowserCommandResult(shell, {
                commandId: command.commandId,
                ok: true,
                result,
              });
            }
          } catch (error) {
            await notifyBrowserCommandResult(shell, {
              commandId: command.commandId,
              error: error instanceof Error ? error.message : String(error),
              ok: false,
            });
          } finally {
            finish();
          }
          return;
        }
        const node = webviewsRef.current.get(targetTabId);
        if (command.type === "reload") {
          setTabs((prev) =>
            prev.map((tab) =>
              tab.id === targetTabId ? { ...tab, loadError: null } : tab
            )
          );
          node?.reload();
        } else if (command.type === "stop") {
          node?.stop();
        } else if (command.type === "goBack") {
          if (node?.canGoBack()) {
            node.goBack();
          }
        } else if (command.type === "goForward" && node?.canGoForward()) {
          node.goForward();
        }
        finish();
      })();
    }, [
      applyBrowserConfigLocally,
      captureWebviewScreenshot,
      clickElementInWebview,
      closeTab,
      inputTextInWebview,
      navigateTab,
      onCommandHandled,
      openInNewTab,
      pendingCommand,
      readPageFromWebview,
      shell,
      waitForSelectorInWebview,
      waitForWebviewNode,
      waitForWebviewSettled,
    ]);

    const headerLabel = activeTab
      ? activeTab.isLoading
        ? t("app.browserLoading")
        : activeTab.pageTitle ||
          activeTab.currentUrl.replace(/^https?:\/\//i, "") ||
          t("app.tabBrowser")
      : t("app.tabBrowser");
    const headerUrl = activeTab?.currentUrl ?? "";
    const userAgentProp = browserConfig.userAgent.trim() || undefined;
    const fingerprintPayloadKey = useMemo(
      () => JSON.stringify(browserConfig.fingerprint),
      [browserConfig.fingerprint]
    );
    const fingerprintScript = useMemo(() => {
      const patch = fingerprintSettingsToInjectPatch(browserConfig.fingerprint);
      return buildBrowserFingerprintStealthScript(patch);
    }, [fingerprintPayloadKey]);
    const browserTabCountLabel = t("app.browserTabsCount", {
      count: String(tabs.length),
    });
    const clearDataTitle = clearDataError || t("app.browserClearData");
    return (
      <div
        className={`ref-agent-review-shell ref-browser-shell ref-browser-shell--${variant}`}
      >
        <div className="ref-agent-review-head">
          <div className="ref-browser-head-main">
            <div className="ref-agent-review-title-stack ref-browser-title-stack">
              <span className="ref-agent-review-kicker">
                <span
                  aria-hidden="true"
                  className={`ref-browser-live-dot${activeTab?.isLoading ? " is-loading" : ""}`}
                />
                {t("app.tabBrowser")}
              </span>
              <span className="ref-agent-review-title" title={headerUrl}>
                {headerLabel}
              </span>
            </div>
            <div
              aria-label={t("app.tabBrowser")}
              className="ref-browser-head-meta"
            >
              <span className="ref-browser-status-chip">
                {browserTabCountLabel}
              </span>
              {variant === "window" ? null : (
                <span
                  className={`ref-browser-status-chip${captureIsActive ? " is-active" : ""}`}
                >
                  {captureIsActive
                    ? t("app.browserCaptureRequestsShort", {
                        count: String(captureTotalCount),
                      })
                    : t("app.browserCaptureReady")}
                </span>
              )}
            </div>
          </div>
          {variant === "window" ? (
            <div className="ref-agent-review-actions">
              <button
                aria-label={t("app.browserOpenSettingsInMain")}
                className="ref-right-icon-tab"
                onClick={onOpenBrowserSettings}
                title={t("app.browserOpenSettingsInMain")}
                type="button"
              >
                <IconSettings />
              </button>
            </div>
          ) : (
            <RightSidebarTabs
              closeSidebar={closeSidebar}
              extraActions={
                <button
                  aria-label={t("app.browserSettings")}
                  className="ref-right-icon-tab"
                  onClick={onOpenBrowserSettings}
                  title={t("app.browserSettings")}
                  type="button"
                >
                  <IconSettings />
                </button>
              }
              hasPlan={hasAgentPlanSidebarContent}
              openView={openView}
              t={t}
            />
          )}
        </div>
        <div className="ref-right-panel-stage">
          <div
            className={`ref-right-panel-view ref-right-panel-view--agent ref-browser-panel ref-browser-panel--${variant}`}
          >
            {browserConfigReady ? (
              <BrowserTabs
                activeTabId={activeTabId}
                onActivateTab={activateTab}
                onCloseTab={closeTab}
                onNewTab={addNewTab}
                t={t}
                tabs={tabs}
              />
            ) : null}
            <BrowserToolbar
              activeTab={activeTab}
              addressInputRef={addressInputRef}
              clearDataBusy={clearDataBusy}
              clearDataConfirmOpen={clearDataConfirmOpen}
              clearDataError={clearDataError}
              clearDataTitle={clearDataTitle}
              onAddressChange={onAddressChange}
              onAddressKeyDown={onAddressKeyDown}
              onAddressSubmit={onAddressSubmit}
              onCancelClearData={() => {
                setClearDataConfirmOpen(false);
                setClearDataError(null);
              }}
              onClearData={() => void clearBrowserData()}
              onGoBack={() => {
                const node = activeWebview();
                if (!node?.canGoBack()) {
                  return;
                }
                node.goBack();
              }}
              onGoForward={() => {
                const node = activeWebview();
                if (!node?.canGoForward()) {
                  return;
                }
                node.goForward();
              }}
              onReloadOrStop={() => {
                const node = activeWebview();
                if (!node) {
                  return;
                }
                if (activeTab?.isLoading) {
                  node.stop();
                  return;
                }
                setTabs((prev) =>
                  prev.map((tab) =>
                    tab.id === activeTabId
                      ? { ...tab, loadError: null }
                      : tab
                  )
                );
                node.reload();
              }}
              onToggleClearDataConfirm={() => {
                setClearDataConfirmOpen((open) => !open);
                setClearDataError(null);
              }}
              t={t}
            />
            {googleLoginNotice ? (
              <div
                className={`ref-browser-capture-banner ref-browser-google-login-notice${
                  googleLoginNotice.kind === "info"
                    ? " ref-browser-capture-banner--info"
                    : ""
                }`}
                role={googleLoginNotice.kind === "error" ? "alert" : "status"}
              >
                <span>
                  {googleLoginNotice.kind === "error"
                    ? googleLoginNotice.message
                    : `${t("app.browserGoogleLoginExternalTitle")} — ${t("app.browserGoogleLoginExternalBody")}`}
                </span>
                <button
                  aria-label={t("common.close")}
                  className="ref-browser-capture-banner-dismiss"
                  onClick={() => setGoogleLoginNotice(null)}
                  title={t("common.close")}
                  type="button"
                >
                  <IconCloseSmall />
                </button>
              </div>
            ) : null}
            <div className="ref-browser-webview-wrap">
              {browserConfigReady && browserPartition ? (
                tabs.map((tab) => (
                  <BrowserTabView
                    active={tab.id === activeTabId}
                    fingerprintScript={fingerprintScript}
                    hookEnabled={
                      captureIsActive &&
                      !isGoogleLoginUrl(tab.currentUrl || tab.requestedUrl)
                    }
                    hookScript={browserHookScript}
                    key={tab.id}
                    onFailLoad={handleTabFailLoad}
                    onHookEvents={handleHookEventsForTab}
                    onLoading={handleTabLoading}
                    onNavigate={handleTabNavigate}
                    onRegisterWebview={handleRegisterWebview}
                    onStorageSnapshot={handleStorageSnapshotForTab}
                    onTitle={handleTabTitle}
                    partition={browserPartition}
                    t={t}
                    tab={tab}
                    userAgent={userAgentProp}
                  />
                ))
              ) : (
                <div className="ref-browser-preparing">
                  <div className="ref-agent-plan-status-title">
                    {t("app.browserPreparing")}
                  </div>
                  <p className="ref-agent-plan-status-body">
                    {t("app.browserSettingsDescription")}
                  </p>
                </div>
              )}
              {activeTab?.loadError ? (
                <div className="ref-browser-error-card" role="status">
                  <div className="ref-browser-error-title">
                    {t("app.browserLoadFailed")}
                  </div>
                  <p className="ref-browser-error-body">
                    {activeTab.loadError.message}
                  </p>
                  {activeTab.loadError.url ? (
                    <p
                      className="ref-browser-error-url"
                      title={activeTab.loadError.url}
                    >
                      {activeTab.loadError.url}
                    </p>
                  ) : null}
                  <button
                    className="ref-browser-error-btn"
                    onClick={() => {
                      const tabId = activeTabId;
                      setTabs((prev) =>
                        prev.map((tab) =>
                          tab.id === tabId ? { ...tab, loadError: null } : tab
                        )
                      );
                      webviewsRef.current.get(tabId)?.reload();
                    }}
                    type="button"
                  >
                    {t("common.refresh")}
                  </button>
                </div>
              ) : null}
            </div>
            <BrowserCaptureDock {...dockProps} />
          </div>
        </div>
      </div>
    );
  }
);
