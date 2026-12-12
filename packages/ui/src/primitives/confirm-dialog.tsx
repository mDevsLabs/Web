'use client';
import { Fragment as ReactFragment, createContext, forwardRef, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode, type CSSProperties, type HTMLAttributes, type InputHTMLAttributes, type ButtonHTMLAttributes, type TextareaHTMLAttributes, type SelectHTMLAttributes, type FormHTMLAttributes, type AnchorHTMLAttributes, type SVGProps, type ComponentPropsWithoutRef } from 'react';
import { Accordion as RAccordion, Dialog as RDialog, DropdownMenu as RDropdown, Popover as RPopover, Tabs as RTabs, Tooltip as RTooltip, Checkbox as RCheckbox, Switch as RSwitch } from 'radix-ui';
import { cx, useControllable } from '../internal/utils.js';
import { ThemeContext, PortalScope } from '../internal/theme.js';
export interface ConfirmDialogProps {
    title: string;
    description: string;
    trigger?: ReactNode;
    open?: boolean;
    defaultOpen?: boolean;
    onOpenChange?: (open: boolean) => void;
    onConfirm: () => void | Promise<void>;
    confirmLabel?: string;
    cancelLabel?: string;
    tone?: 'default' | 'destructive';
    loading?: boolean;
    container?: HTMLElement | null;
    className?: string;
}
export function ConfirmDialog({ title, description, trigger, onConfirm, confirmLabel = 'Confirmer', cancelLabel = 'Annuler', tone = 'default', loading = false, container, className, ...props }: ConfirmDialogProps) {
    const descriptionId = useId();
    return (
        <RDialog.Root {...props}>
            {trigger && <RDialog.Trigger asChild>{trigger}</RDialog.Trigger>}
            <RDialog.Portal container={container}>
                <PortalScope>
                    <RDialog.Overlay className="md-overlay"/>
                    <RDialog.Content className={cx('md-glass md-dialog', className)} aria-describedby={descriptionId}>
                        <RDialog.Title>{title}</RDialog.Title>
                        <RDialog.Description id={descriptionId} className="md-muted">{description}</RDialog.Description>
                        <div className="md-cluster">
                            <RDialog.Close type="button" className="md-button md-button-outline" disabled={loading}>{cancelLabel}</RDialog.Close>
                            <RDialog.Close
                                type="button"
                                disabled={loading}
                                aria-busy={loading || undefined}
                                className={cx('md-button', tone === 'destructive' && 'md-button-danger')}
                                onClick={() => { void onConfirm(); }}
                            >
                                {loading && <span className="md-spinner" aria-hidden="true"/>}
                                {confirmLabel}
                            </RDialog.Close>
                        </div>
                    </RDialog.Content>
                </PortalScope>
            </RDialog.Portal>
        </RDialog.Root>
    );
}
