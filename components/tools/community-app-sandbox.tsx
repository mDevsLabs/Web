"use client";

import { AlertTriangleIcon, ShieldCheckIcon } from "@mdevs/icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  extractSafeIframeOrigin,
  type HostToIframeMessage,
  MAI_APP_IFRAME_SANDBOX,
  validateIframeMessage,
} from "@/lib/tools-platform/iframe-bridge";
import type { AppUiConfig } from "@/lib/tools-platform/manifest";

/**
 * Conteneur d'interface isolée pour Applications de la communauté (Q22) :
 * - Mode `declarative` : rendu natif mAI sans hébergement tiers.
 * - Mode `iframe` : consentement explicite avant chargement, sandbox strict
 *   (`allow-scripts allow-forms`), `referrerPolicy="no-referrer"`, et pont
 *   `postMessage` vérifiant `event.source` et `event.origin`.
 */
export function CommunityAppSandbox({
  appName,
  onInvokeAction,
  ui,
}: {
  appName: string;
  onInvokeAction?: (
    toolId: string,
    args: Record<string, unknown>
  ) => Promise<{ data?: unknown; error?: string; ok: boolean }>;
  ui: AppUiConfig;
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [consented, setConsented] = useState(false);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState<string | null>(null);

  const expectedOrigin = useMemo(
    () => (ui.mode === "iframe" ? extractSafeIframeOrigin(ui.entryUrl) : null),
    [ui]
  );

  useEffect(() => {
    if (ui.mode !== "iframe" || !consented || !expectedOrigin) {
      return;
    }

    const postToIframe = (message: HostToIframeMessage) => {
      iframeRef.current?.contentWindow?.postMessage(message, expectedOrigin);
    };

    const handleMessage = async (event: MessageEvent) => {
      const msg = validateIframeMessage({
        event,
        expectedOrigin,
        iframeWindow: iframeRef.current?.contentWindow ?? null,
      });
      if (!msg) {
        return;
      }
      if (msg.type === "mai:ready") {
        const isDark = document.documentElement.classList.contains("dark");
        postToIframe({
          protocol: "mai-app-bridge/1",
          theme: isDark ? "dark" : "light",
          type: "mai:theme",
        });
        return;
      }
      if (msg.type === "mai:invoke_action") {
        if (!ui.allowToolCalls || !onInvokeAction) {
          postToIframe({
            error:
              "Les appels d'actions depuis cette interface sont désactivés.",
            ok: false,
            protocol: "mai-app-bridge/1",
            requestId: msg.requestId,
            type: "mai:action_result",
          });
          return;
        }
        const res = await onInvokeAction(msg.toolId, msg.args);
        postToIframe({
          data: res.data,
          error: res.error,
          ok: res.ok,
          protocol: "mai-app-bridge/1",
          requestId: msg.requestId,
          type: "mai:action_result",
        });
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [consented, expectedOrigin, onInvokeAction, ui]);

  if (ui.mode === "none") {
    return null;
  }

  if (ui.mode === "declarative") {
    const handleDeclarativeSubmit = async (
      event: React.FormEvent<HTMLFormElement>
    ) => {
      event.preventDefault();
      if (!ui.actionToolId || !onInvokeAction) {
        return;
      }
      setRunning(true);
      setOutput(null);
      try {
        const result = await onInvokeAction(ui.actionToolId, formValues);
        setOutput(
          JSON.stringify(
            result.ok ? result.data : { error: result.error },
            null,
            2
          )
        );
      } finally {
        setRunning(false);
      }
    };

    return (
      <form
        className="surface-card flex flex-col gap-4"
        onSubmit={handleDeclarativeSubmit}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">{ui.title}</h3>
          <span className="text-xs text-muted-foreground">
            UI déclarative mAI
          </span>
        </div>
        {ui.fields.map((field) => (
          <label className="flex flex-col gap-1.5 text-xs" key={field.key}>
            <span className="font-medium text-foreground">
              {field.label}
              {field.required ? (
                <span className="ml-0.5 text-destructive">*</span>
              ) : null}
            </span>
            {field.type === "textarea" ? (
              <textarea
                className="field-input min-h-20 py-2 text-sm"
                onChange={(e) =>
                  setFormValues((prev) => ({
                    ...prev,
                    [field.key]: e.target.value,
                  }))
                }
                placeholder={field.placeholder}
                required={field.required}
                value={formValues[field.key] ?? field.defaultValue ?? ""}
              />
            ) : (
              <input
                className="field-input h-9 text-sm"
                onChange={(e) =>
                  setFormValues((prev) => ({
                    ...prev,
                    [field.key]: e.target.value,
                  }))
                }
                placeholder={field.placeholder}
                required={field.required}
                type={field.type === "number" ? "number" : "text"}
                value={formValues[field.key] ?? field.defaultValue ?? ""}
              />
            )}
          </label>
        ))}
        <Button disabled={running} size="sm" type="submit">
          {running ? "Exécution…" : ui.submitLabel}
        </Button>
        {output ? (
          <pre className="surface-muted max-h-64 overflow-auto text-xs">
            {output}
          </pre>
        ) : null}
      </form>
    );
  }

  if (!expectedOrigin) {
    return (
      <div className="surface-muted flex items-center gap-2 text-xs text-destructive">
        <AlertTriangleIcon className="size-4 shrink-0" />
        <span>URL d&apos;interface invalide : seul HTTPS est autorisé.</span>
      </div>
    );
  }

  if (!consented) {
    return (
      <div className="surface-card flex flex-col gap-3">
        <div className="flex items-start gap-2.5">
          <ShieldCheckIcon className="mt-0.5 size-5 shrink-0 text-info" />
          <div className="flex flex-col gap-1">
            <h3 className="text-sm font-semibold text-foreground">
              Interface externe isolée — {appName}
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Cette application charge une interface externe depuis{" "}
              <code className="font-mono text-foreground">
                {expectedOrigin}
              </code>{" "}
              dans un bac à sable strict (aucun accès à votre session, vos
              cookies ni vos secrets mAI).
            </p>
          </div>
        </div>
        <div>
          <Button onClick={() => setConsented(true)} size="sm" type="button">
            Charger l&apos;interface isolée
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="surface-card overflow-hidden p-0">
      <div className="flex items-center justify-between border-b border-border/60 px-3 py-2 text-xs text-muted-foreground">
        <span>Interface isolée · {expectedOrigin}</span>
        <span>Sandbox actif</span>
      </div>
      <iframe
        className="w-full border-0 bg-background"
        ref={iframeRef}
        referrerPolicy="no-referrer"
        sandbox={MAI_APP_IFRAME_SANDBOX}
        src={ui.entryUrl}
        style={{ height: `${ui.heightPx}px` }}
        title={`Interface isolée de ${appName}`}
      />
    </div>
  );
}
