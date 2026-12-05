import { type MutableRefObject, useCallback } from "react";
import type { TFunction } from "../i18n";
import {
  type BrowserFailEvent,
  type BrowserTab,
  normalizeBrowserExtractedText,
  safeGetWebviewUrl,
} from "./index";

export function useWebviewAutomation({
  t,
  tabsRef,
  webviewsRef,
}: {
  t: TFunction;
  tabsRef: MutableRefObject<BrowserTab[]>;
  webviewsRef: MutableRefObject<Map<string, MaiShellWebviewElement>>;
}) {
    const waitForWebviewNode = useCallback(
      (
        tabId: string,
        timeoutMs = 10_000,
        signal?: AbortSignal
      ): Promise<MaiShellWebviewElement> => {
        const startedAt = Date.now();
        return new Promise((resolve, reject) => {
          let timer: number | null = null;
          const cleanup = () => {
            if (timer !== null) {
              clearTimeout(timer);
              timer = null;
            }
            signal?.removeEventListener("abort", onAbort);
          };
          const onAbort = () => {
            cleanup();
            reject(new DOMException("Aborted", "AbortError"));
          };
          if (signal?.aborted) {
            reject(new DOMException("Aborted", "AbortError"));
            return;
          }
          signal?.addEventListener("abort", onAbort, { once: true });
          const tick = () => {
            if (signal?.aborted) {
              cleanup();
              reject(new DOMException("Aborted", "AbortError"));
              return;
            }
            const node = webviewsRef.current.get(tabId);
            if (node) {
              cleanup();
              resolve(node);
              return;
            }
            if (Date.now() - startedAt >= timeoutMs) {
              cleanup();
              reject(
                new Error("Timed out waiting for browser tab to become ready.")
              );
              return;
            }
            timer = window.setTimeout(tick, 50);
          };
          tick();
        });
      },
      []
    );

    const waitForWebviewSettled = useCallback(
      (
        node: MaiShellWebviewElement,
        tabId: string,
        timeoutMs = 15_000
      ): Promise<void> => {
        const currentTab = tabsRef.current.find((tab) => tab.id === tabId);
        if (!currentTab?.isLoading) {
          return Promise.resolve();
        }
        return new Promise((resolve, reject) => {
          const cleanup = () => {
            window.clearTimeout(timer);
            node.removeEventListener("did-stop-loading", handleStopLoading);
            node.removeEventListener("did-fail-load", handleFailLoad);
          };
          const handleStopLoading = () => {
            cleanup();
            resolve();
          };
          const handleFailLoad = (event: Event) => {
            const failEvent = event as BrowserFailEvent;
            if (failEvent.isMainFrame === false || failEvent.errorCode === -3) {
              return;
            }
            cleanup();
            reject(
              new Error(
                String(failEvent.errorDescription ?? t("app.browserLoadFailed"))
              )
            );
          };
          const timer = window.setTimeout(() => {
            cleanup();
            reject(new Error("Timed out waiting for page load to finish."));
          }, timeoutMs);
          node.addEventListener("did-stop-loading", handleStopLoading);
          node.addEventListener("did-fail-load", handleFailLoad);
        });
      },
      [t]
    );

    const readPageFromWebview = useCallback(
      async (
        node: MaiShellWebviewElement,
        options: { selector?: string; includeHtml?: boolean; maxChars?: number }
      ): Promise<Record<string, unknown>> => {
        const maxChars = Math.min(
          Math.max(500, Math.floor(options.maxChars ?? 12_000)),
          50_000
        );
        const script = `
				(() => {
					const args = ${JSON.stringify({
            includeHtml: options.includeHtml === true,
            maxChars,
            selector: options.selector ?? "",
          })};
					const root = args.selector ? document.querySelector(args.selector) : (document.body || document.documentElement);
					if (!root) {
						return {
							ok: false,
							error: args.selector ? 'Selector did not match any element.' : 'Page body is unavailable.',
						};
					}
					const rawText = String(root.innerText || root.textContent || '');
					const htmlText = args.includeHtml
						? String(root.outerHTML || root.innerHTML || '').slice(0, Math.min(args.maxChars, 30000))
						: '';
					const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
						.map((el) => String(el.textContent || '').trim())
						.filter(Boolean)
						.slice(0, 20);
					const links = Array.from(root.querySelectorAll('a[href]'))
						.map((el) => ({
							text: String(el.textContent || '').trim(),
							href: String(el.getAttribute('href') || '').trim(),
						}))
						.filter((item) => item.href)
						.slice(0, 20);
					const metaDescription = document.querySelector('meta[name="description"]')?.getAttribute('content') || '';
					return {
						ok: true,
						url: location.href,
						title: document.title || '',
						lang: document.documentElement?.lang || '',
						selector: args.selector || null,
						metaDescription: metaDescription || '',
						text: rawText,
						totalTextLength: rawText.length,
						headings,
						links,
						html: htmlText || undefined,
					};
				})()
			`;
        const result = await node.executeJavaScript<Record<string, unknown>>(
          script,
          true
        );
        if (result?.ok === false) {
          throw new Error(
            String(result.error ?? "Failed to read page content.")
          );
        }
        const text = normalizeBrowserExtractedText(
          String(result?.text ?? ""),
          maxChars
        );
        return {
          headings: Array.isArray(result?.headings) ? result.headings : [],
          lang: String(result?.lang ?? ""),
          links: Array.isArray(result?.links) ? result.links : [],
          metaDescription: String(result?.metaDescription ?? ""),
          selector: result?.selector ?? null,
          text,
          title: String(result?.title ?? ""),
          totalTextLength:
            Number(result?.totalTextLength ?? text.length) || text.length,
          url: String(result?.url ?? safeGetWebviewUrl(node)),
          ...(options.includeHtml ? { html: String(result?.html ?? "") } : {}),
        };
      },
      []
    );

    const clickElementInWebview = useCallback(
      async (
        node: MaiShellWebviewElement,
        options: { selector: string }
      ): Promise<Record<string, unknown>> => {
        // Phase 1（同步脚本）：定位元素、滚到视口、fire-and-forget 启动光标动画。
        // 不在脚本里 await 异步动画，避免 executeJavaScript 持有的 Promise 跨过
        // click 触发的页面导航后失效（GUEST_VIEW_MANAGER_CALL 错误根因）。
        const setupScript = `
				(() => {
					const args = ${JSON.stringify({ selector: options.selector })};
					const target = document.querySelector(args.selector);
					if (!target) {
						return { ok: false, error: 'Selector did not match any element.' };
					}
					if (!(target instanceof HTMLElement)) {
						return { ok: false, error: 'Matched node is not an HTMLElement.' };
					}
					target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
					const rect = target.getBoundingClientRect();
					const cx = Math.round(rect.left + rect.width / 2);
					const cy = Math.round(rect.top + rect.height / 2);
					try {
						const cursor = window.__asyncAiCursor;
						if (cursor && typeof cursor.moveTo === 'function') {
							const labelText = String(target.innerText || target.textContent || target.getAttribute('aria-label') || target.tagName.toLowerCase()).trim().slice(0, 40);
							if (typeof cursor.label === 'function') cursor.label('点击 ' + (labelText || '元素'), 1800);
							cursor.show();
							// fire-and-forget; 渲染器侧 sleep 再发 click 脚本
							Promise.resolve(cursor.moveTo(cx, cy)).then(() => cursor.click(cx, cy)).catch(() => {});
						}
					} catch { /* decorative */ }
					return { ok: true, cx, cy };
				})()
			`;
        const setup = await node.executeJavaScript<Record<string, unknown>>(
          setupScript,
          false
        );
        if (setup?.ok === false) {
          throw new Error(String(setup.error ?? "Failed to locate element."));
        }
        // 等光标动画走完（缓动 ~500ms + hover ~200ms + click 闪 ~150ms）。
        await new Promise((r) => setTimeout(r, 850));

        // Phase 2（同步脚本）：真实点击 + 读取结果。executeJavaScript 同步返回，
        // 即便 click 触发了页面导航，这次 IPC 已经先完成了 send/return 周期。
        const clickScript = `
				(() => {
					const args = ${JSON.stringify({ selector: options.selector })};
					const target = document.querySelector(args.selector);
					if (!target || !(target instanceof HTMLElement)) {
						return { ok: false, error: 'Element no longer present.' };
					}
					target.focus?.();
					const rect = target.getBoundingClientRect();
					const cx = Math.round(rect.left + rect.width / 2);
					const cy = Math.round(rect.top + rect.height / 2);
					const beforeUrl = location.href;
					const beforeTitle = document.title || '';
					if (typeof target.click === 'function') {
						target.click();
					} else {
						target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
					}
					return {
						ok: true,
						selector: args.selector,
						tagName: target.tagName.toLowerCase(),
						text: String(target.innerText || target.textContent || '').trim().slice(0, 500),
						href: target instanceof HTMLAnchorElement ? target.href : '',
						x: cx,
						y: cy,
						urlBefore: beforeUrl,
						titleBefore: beforeTitle,
						urlAfter: location.href,
						titleAfter: document.title || '',
					};
				})()
			`;
        const result = await node.executeJavaScript<Record<string, unknown>>(
          clickScript,
          true
        );
        if (result?.ok === false) {
          throw new Error(String(result.error ?? "Failed to click element."));
        }
        return {
          clickPoint: {
            x: Number(result?.x ?? 0) || 0,
            y: Number(result?.y ?? 0) || 0,
          },
          href: String(result?.href ?? ""),
          selector: String(result?.selector ?? options.selector),
          tagName: String(result?.tagName ?? ""),
          text: String(result?.text ?? ""),
          title: String(result?.titleAfter ?? ""),
          url: String(result?.urlAfter ?? safeGetWebviewUrl(node)),
          urlAfter: String(result?.urlAfter ?? safeGetWebviewUrl(node)),
          urlBefore: String(result?.urlBefore ?? ""),
        };
      },
      []
    );

    const inputTextInWebview = useCallback(
      async (
        node: MaiShellWebviewElement,
        options: { selector: string; text: string; pressEnter?: boolean }
      ): Promise<Record<string, unknown>> => {
        // Phase 1（同步）：定位、滚动、fire-and-forget 启动光标动画
        const setupScript = `
				(() => {
					const args = ${JSON.stringify({ selector: options.selector })};
					const target = document.querySelector(args.selector);
					if (!target) return { ok: false, error: 'Selector did not match any element.' };
					if (!(target instanceof HTMLElement)) return { ok: false, error: 'Matched node is not an HTMLElement.' };
					target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
					const rect = target.getBoundingClientRect();
					const cx = Math.round(rect.left + rect.width / 2);
					const cy = Math.round(rect.top + rect.height / 2);
					try {
						const cursor = window.__asyncAiCursor;
						if (cursor && typeof cursor.moveTo === 'function') {
							const labelHint = target.getAttribute('placeholder') || target.getAttribute('aria-label') || target.getAttribute('name') || target.tagName.toLowerCase();
							if (typeof cursor.label === 'function') cursor.label('填写 ' + String(labelHint).slice(0, 40), 2000);
							cursor.show();
							Promise.resolve(cursor.moveTo(cx, cy)).then(() => cursor.click(cx, cy)).catch(() => {});
						}
					} catch { /* decorative */ }
					return { ok: true, cx, cy };
				})()
			`;
        const setup = await node.executeJavaScript<Record<string, unknown>>(
          setupScript,
          false
        );
        if (setup?.ok === false) {
          throw new Error(String(setup.error ?? "Failed to locate input."));
        }
        await new Promise((r) => setTimeout(r, 850));

        // Phase 2（同步）：填值 + 逐字向 KeyCastr HUD 推送 + 可选回车
        const script = `
				(() => {
					const args = ${JSON.stringify({
            pressEnter: options.pressEnter === true,
            selector: options.selector,
            text: options.text,
          })};
					const target = document.querySelector(args.selector);
					if (!target) {
						return { ok: false, error: 'Selector did not match any element.' };
					}
					if (!(target instanceof HTMLElement)) {
						return { ok: false, error: 'Matched node is not an HTMLElement.' };
					}
					const dispatchInput = (el) => {
						el.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
						el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
					};
					const setNativeValue = (el, value) => {
						const proto =
							el instanceof HTMLTextAreaElement
								? HTMLTextAreaElement.prototype
								: el instanceof HTMLInputElement
									? HTMLInputElement.prototype
									: el instanceof HTMLSelectElement
										? HTMLSelectElement.prototype
										: null;
						const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
						if (descriptor?.set) {
							descriptor.set.call(el, value);
						} else {
							el.value = value;
						}
					};
					const cursor = window.__asyncAiCursor;
					target.focus?.();
					let mode = 'unknown';
					const isFormControl =
						target instanceof HTMLInputElement ||
						target instanceof HTMLTextAreaElement ||
						target instanceof HTMLSelectElement;
					const useEditable = !isFormControl && target.isContentEditable;
					mode = isFormControl
						? target instanceof HTMLTextAreaElement
							? 'textarea'
							: target instanceof HTMLSelectElement
								? 'select'
								: 'input'
						: useEditable
							? 'contenteditable'
							: 'value' in target
								? 'value-property'
								: 'textContent';
					if (isFormControl) {
						setNativeValue(target, args.text);
						dispatchInput(target);
					} else if (useEditable) {
						target.textContent = args.text;
						dispatchInput(target);
					} else if ('value' in target) {
						try { target.value = args.text; dispatchInput(target); }
						catch { target.textContent = args.text; dispatchInput(target); }
					} else {
						target.textContent = args.text;
						dispatchInput(target);
					}
					// HUD 逐字滚出来（annulable: limite à 200 chars, timers trackés).
					try {
						if (cursor && typeof cursor.key === 'function' && args.text.length > 0) {
							const slice = args.text.slice(0, 200);
							const stagger = args.text.length > 60 ? 35 : 70;
							const timers: number[] = [];
							for (let i = 0; i < slice.length; i++) {
								const ch = slice.charAt(i);
								timers.push(window.setTimeout(() => {
									try {
										if (cursor.isConnected) cursor.key(ch);
									} catch { /* */ }
								}, i * stagger));
							}
							// Annule si le noeud est détaché avant la fin.
							const total = slice.length * stagger + 50;
							window.setTimeout(() => {
								for (const id of timers) clearTimeout(id);
							}, total + 5000);
						}
					} catch { /* decorative */ }
					if (args.pressEnter) {
						const keyboardInit = {
							key: 'Enter',
							code: 'Enter',
							keyCode: 13,
							which: 13,
							bubbles: true,
							cancelable: true,
						};
						try {
							if (cursor && typeof cursor.key === 'function') {
								const enterDelay = Math.min(args.text.length, 200) * (args.text.length > 60 ? 35 : 70);
								window.setTimeout(() => {
									try {
										if (cursor.isConnected) cursor.key('Enter');
									} catch { /* */ }
								}, enterDelay);
							}
						} catch { /* decorative */ }
						target.dispatchEvent(new KeyboardEvent('keydown', keyboardInit));
						target.dispatchEvent(new KeyboardEvent('keypress', keyboardInit));
						target.dispatchEvent(new KeyboardEvent('keyup', keyboardInit));
						const form = target.closest('form');
						if (form instanceof HTMLFormElement) {
							if (typeof form.requestSubmit === 'function') {
								form.requestSubmit();
							} else {
								form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
							}
						}
					}
					const value =
						target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
							? target.value
							: target.isContentEditable
								? String(target.textContent || '')
								: 'value' in target
									? String(target.value ?? '')
									: String(target.textContent || '');
					return {
						ok: true,
						selector: args.selector,
						mode,
						tagName: target.tagName.toLowerCase(),
						value,
						pressEnter: args.pressEnter,
						url: location.href,
						title: document.title || '',
					};
				})()
			`;
        const result = await node.executeJavaScript<Record<string, unknown>>(
          script,
          true
        );
        if (result?.ok === false) {
          throw new Error(String(result.error ?? "Failed to input text."));
        }
        return {
          mode: String(result?.mode ?? ""),
          pressEnter: result?.pressEnter === true,
          selector: String(result?.selector ?? options.selector),
          tagName: String(result?.tagName ?? ""),
          title: String(result?.title ?? ""),
          url: String(result?.url ?? safeGetWebviewUrl(node)),
          value: String(result?.value ?? options.text),
        };
      },
      []
    );

    const waitForSelectorInWebview = useCallback(
      async (
        node: MaiShellWebviewElement,
        options: { selector: string; visible?: boolean; timeoutMs?: number }
      ): Promise<Record<string, unknown>> => {
        const timeoutMs = Math.min(
          Math.max(500, Math.floor(options.timeoutMs ?? 20_000)),
          60_000
        );
        const script = `
				(() => {
					const args = ${JSON.stringify({
            selector: options.selector,
            timeoutMs,
            visible: options.visible === true,
          })};
					const root = document.documentElement || document.body;
					if (!root) {
						return Promise.resolve({
							ok: false,
							error: 'Document root is unavailable.',
						});
					}
					const isVisible = (el) => {
						if (!(el instanceof HTMLElement)) {
							return false;
						}
						const style = window.getComputedStyle(el);
						if (!style || style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
							return false;
						}
						const rect = el.getBoundingClientRect();
						return rect.width > 0 && rect.height > 0;
					};
					const snapshot = (el) => {
						const rect = el instanceof HTMLElement ? el.getBoundingClientRect() : { width: 0, height: 0 };
						return {
							ok: true,
							selector: args.selector,
							tagName: el instanceof Element ? el.tagName.toLowerCase() : '',
							text: el instanceof Element ? String(el.innerText || el.textContent || '').trim().slice(0, 500) : '',
							visible: isVisible(el),
							url: location.href,
							title: document.title || '',
							width: Math.round(rect.width || 0),
							height: Math.round(rect.height || 0),
						};
					};
					const findMatch = () => {
						const el = document.querySelector(args.selector);
						if (!el) {
							return null;
						}
						if (args.visible && !isVisible(el)) {
							return null;
						}
						return el;
					};
					const immediate = findMatch();
					if (immediate) {
						return Promise.resolve(snapshot(immediate));
					}
					return new Promise((resolve) => {
						const observer = new MutationObserver(() => {
							const match = findMatch();
							if (!match) {
								return;
							}
							cleanup();
							resolve(snapshot(match));
						});
						const cleanup = () => {
							window.clearTimeout(timer);
							observer.disconnect();
						};
						const timer = window.setTimeout(() => {
							cleanup();
							resolve({
								ok: false,
								error: args.visible
									? 'Timed out waiting for a visible element matching the selector.'
									: 'Timed out waiting for an element matching the selector.',
							});
						}, args.timeoutMs);
						observer.observe(root, {
							childList: true,
							subtree: true,
							attributes: true,
							attributeFilter: ['class', 'style', 'hidden', 'aria-hidden'],
						});
					});
				})()
			`;
        const result = await node.executeJavaScript<Record<string, unknown>>(
          script,
          true
        );
        if (result?.ok === false) {
          throw new Error(
            String(result.error ?? "Failed while waiting for selector.")
          );
        }
        return {
          selector: String(result?.selector ?? options.selector),
          size: {
            height: Number(result?.height ?? 0) || 0,
            width: Number(result?.width ?? 0) || 0,
          },
          tagName: String(result?.tagName ?? ""),
          text: String(result?.text ?? ""),
          timeoutMs,
          title: String(result?.title ?? ""),
          url: String(result?.url ?? safeGetWebviewUrl(node)),
          visible: result?.visible === true,
        };
      },
      []
    );

    const captureWebviewScreenshot = useCallback(
      async (
        node: MaiShellWebviewElement
      ): Promise<Record<string, unknown>> => {
        const image = await node.capturePage();
        const size = image.getSize();
        return {
          dataUrl: image.toDataURL(),
          height: size.height,
          title:
            tabsRef.current.find(
              (tab) => webviewsRef.current.get(tab.id) === node
            )?.pageTitle ?? "",
          url: safeGetWebviewUrl(node),
          width: size.width,
        };
      },
      []
    );

  return {
    captureWebviewScreenshot,
    clickElementInWebview,
    inputTextInWebview,
    readPageFromWebview,
    waitForSelectorInWebview,
    waitForWebviewNode,
    waitForWebviewSettled,
  };
}
