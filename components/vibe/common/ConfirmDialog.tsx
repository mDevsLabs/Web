/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — CONFIRM DIALOG (src/components/common/ConfirmDialog.tsx)
 * Confirmation in-app thémée (clair/sombre) remplaçant les dialogues natifs
 * (window.confirm / window.prompt) : tons par défaut et danger, mode saisie
 * optionnel (ex. URL de lien). Styles alignés sur les modales de Messages.
 * ============================================================================
 */

import { AlertTriangleIcon as AlertTriangle } from "@mdevs/icons";
import { Button } from "@mdevs/ui/primitives/button";
import { ConfirmDialog as MdevsConfirmDialog } from "@mdevs/ui/primitives/confirm-dialog";
import { Dialog } from "@mdevs/ui/primitives/dialog";
import { Input } from "@mdevs/ui/primitives/input";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useVibePortalContainer } from "@/components/vibe/common/portal-container";

export interface ConfirmDialogInput {
  initialValue?: string;
  maxLength?: number;
  placeholder?: string;
  type?: "text" | "url";
}

export interface ConfirmDialogProps {
  cancelLabel?: string;
  confirmLabel?: string;
  input?: ConfirmDialogInput;
  message?: string;
  onCancel: () => void;
  onConfirm: (value?: string) => void;
  open: boolean;
  title: string;
  tone?: "default" | "danger";
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  message,
  confirmLabel = "Confirmer",
  cancelLabel = "Annuler",
  tone = "default",
  input,
  onConfirm,
  onCancel,
}) => {
  const [value, setValue] = useState(input?.initialValue || "");
  const inputRef = useRef<HTMLInputElement>(null);
  const portalContainer = useVibePortalContainer();

  useEffect(() => {
    if (open) setValue(input?.initialValue || "");
  }, [open, input?.initialValue]);

  useEffect(() => {
    if (open && input) setTimeout(() => inputRef.current?.focus(), 30);
  }, [open, input]);

  if (!input) {
    return (
      <MdevsConfirmDialog
        cancelLabel={cancelLabel}
        className="w-full max-w-sm vibe-chat-modal-content rounded-3xl p-5 text-zinc-900 vibe-dark:text-white"
        confirmLabel={confirmLabel}
        container={portalContainer}
        description={message || ""}
        onConfirm={() => onConfirm(undefined)}
        onOpenChange={(next) => {
          if (!next) onCancel();
        }}
        open={open}
        title={title}
        tone={tone === "danger" ? "destructive" : "default"}
      />
    );
  }

  const disabled = !value.trim();

  return (
    <Dialog
      className="w-full max-w-sm vibe-chat-modal-content rounded-3xl p-5 text-zinc-900 vibe-dark:text-white"
      container={portalContainer}
      description={message}
      footer={
        <div className="flex justify-end gap-2">
          <Button
            className="vibe-chat-modal-btn py-2 px-4 text-[11px] font-semibold"
            onClick={onCancel}
            size="sm"
            variant="ghost"
          >
            {cancelLabel}
          </Button>
          <Button
            className="vibe-chat-accent-btn py-2 px-4 text-[11px] font-bold disabled:opacity-40"
            disabled={disabled}
            onClick={() => onConfirm(value)}
            size="sm"
            style={{
              backgroundColor:
                tone === "danger" ? "#ef4444" : "var(--vibe-accent, #ffffff)",
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      }
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
      open={open}
      title={title}
    >
      <div className="space-y-3">
        {tone === "danger" && (
          <div className="flex items-center gap-1.5 text-[11px] text-red-500">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>Action sensible</span>
          </div>
        )}
        <Input
          className="vibe-chat-search-input w-full p-2.5 rounded-xl text-xs focus-visible:ring-2 focus-visible:ring-zinc-400/60"
          maxLength={input.maxLength}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (!disabled) onConfirm(value);
            }
          }}
          placeholder={input.placeholder}
          ref={inputRef}
          type={input.type || "text"}
          value={value}
        />
      </div>
    </Dialog>
  );
};

export interface ConfirmOptions {
  cancelLabel?: string;
  confirmLabel?: string;
  message?: string;
  title: string;
  tone?: "default" | "danger";
}

/**
 * Confirmation impérative : `await confirm({...})` renvoie true/false,
 * `await confirmInput({..., input})` renvoie la saisie ou null.
 * L'élément `confirmDialog` doit être rendu dans la page.
 */
export function useConfirmDialog() {
  const [state, setState] = useState<
    | (ConfirmOptions & {
        input?: ConfirmDialogInput;
        resolve: (r: string | boolean | null) => void;
      })
    | null
  >(null);

  const confirm = useCallback(
    (opts: ConfirmOptions) =>
      new Promise<boolean>((resolve) =>
        setState({ ...opts, resolve: (r) => resolve(r === true) })
      ),
    []
  );

  const confirmInput = useCallback(
    (opts: ConfirmOptions & { input: ConfirmDialogInput }) =>
      new Promise<string | null>((resolve) =>
        setState({
          ...opts,
          resolve: (r) => resolve(typeof r === "string" ? r : null),
        })
      ),
    []
  );

  const close = (r: string | boolean | null) => {
    const current = state;
    setState(null);
    current?.resolve(r);
  };

  const confirmDialog = (
    <ConfirmDialog
      cancelLabel={state?.cancelLabel}
      confirmLabel={state?.confirmLabel}
      input={state?.input}
      message={state?.message}
      onCancel={() => close(null)}
      onConfirm={(value) => close(state?.input ? (value ?? null) : true)}
      open={Boolean(state)}
      title={state?.title || ""}
      tone={state?.tone}
    />
  );

  return { confirm, confirmDialog, confirmInput };
}
