/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — CONFIRM DIALOG (src/components/common/ConfirmDialog.tsx)
 * Confirmation in-app thémée (clair/sombre) remplaçant les dialogues natifs
 * (window.confirm / window.prompt) : tons par défaut et danger, mode saisie
 * optionnel (ex. URL de lien). Styles alignés sur les modales de Messages.
 * ============================================================================
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangleIcon as AlertTriangle } from "@mdevs/icons";
import { Button } from '@mdevs/ui/primitives/button';
import { ConfirmDialog as MdevsConfirmDialog } from '@mdevs/ui/primitives/confirm-dialog';
import { Dialog } from '@mdevs/ui/primitives/dialog';
import { Input } from '@mdevs/ui/primitives/input';
import { useVibePortalContainer } from './portal-container';

export interface ConfirmDialogInput {
  type?: 'text' | 'url';
  placeholder?: string;
  initialValue?: string;
  maxLength?: number;
}

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
  input?: ConfirmDialogInput;
  onConfirm: (value?: string) => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  message,
  confirmLabel = 'Confirmer',
  cancelLabel = 'Annuler',
  tone = 'default',
  input,
  onConfirm,
  onCancel,
}) => {
  const [value, setValue] = useState(input?.initialValue || '');
  const inputRef = useRef<HTMLInputElement>(null);
  const portalContainer = useVibePortalContainer();

  useEffect(() => {
    if (open) setValue(input?.initialValue || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (open && input) setTimeout(() => inputRef.current?.focus(), 30);
  }, [open, input]);

  if (!input) {
    return (
      <MdevsConfirmDialog
        open={open}
        title={title}
        description={message || ''}
        confirmLabel={confirmLabel}
        cancelLabel={cancelLabel}
        tone={tone === 'danger' ? 'destructive' : 'default'}
        container={portalContainer}
        className="w-full max-w-sm vibe-chat-modal-content rounded-3xl p-5 text-zinc-900 dark:text-white"
        onConfirm={() => onConfirm(undefined)}
        onOpenChange={(next) => {
          if (!next) onCancel();
        }}
      />
    );
  }

  const disabled = !value.trim();

  return (
    <Dialog
      open={open}
      title={title}
      description={message}
      container={portalContainer}
      className="w-full max-w-sm vibe-chat-modal-content rounded-3xl p-5 text-zinc-900 dark:text-white"
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
      footer={
        <div className="flex justify-end gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={onCancel}
            className="vibe-chat-modal-btn py-2 px-4 text-[11px] font-semibold"
          >
            {cancelLabel}
          </Button>
          <Button
            size="sm"
            onClick={() => onConfirm(value)}
            disabled={disabled}
            style={{ backgroundColor: tone === 'danger' ? '#ef4444' : 'var(--vibe-accent, #ffffff)' }}
            className="vibe-chat-accent-btn py-2 px-4 text-[11px] font-bold disabled:opacity-40"
          >
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        {tone === 'danger' && (
          <div className="flex items-center gap-1.5 text-[11px] text-red-500">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>Action sensible</span>
          </div>
        )}
        <Input
          ref={inputRef}
          type={input.type || 'text'}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (!disabled) onConfirm(value);
            }
          }}
          maxLength={input.maxLength}
          placeholder={input.placeholder}
          className="vibe-chat-search-input w-full p-2.5 rounded-xl text-xs focus-visible:ring-2 focus-visible:ring-zinc-400/60"
        />
      </div>
    </Dialog>
  );
};

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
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
      new Promise<boolean>((resolve) => setState({ ...opts, resolve: (r) => resolve(r === true) })),
    []
  );

  const confirmInput = useCallback(
    (opts: ConfirmOptions & { input: ConfirmDialogInput }) =>
      new Promise<string | null>((resolve) =>
        setState({ ...opts, resolve: (r) => resolve(typeof r === 'string' ? r : null) })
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
      open={Boolean(state)}
      title={state?.title || ''}
      message={state?.message}
      confirmLabel={state?.confirmLabel}
      cancelLabel={state?.cancelLabel}
      tone={state?.tone}
      input={state?.input}
      onConfirm={(value) => close(state?.input ? value ?? null : true)}
      onCancel={() => close(null)}
    />
  );

  return { confirm, confirmInput, confirmDialog };
}
