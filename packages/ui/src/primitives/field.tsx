'use client';
import { cloneElement, isValidElement, Fragment as ReactFragment, createContext, forwardRef, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode, type CSSProperties, type HTMLAttributes, type InputHTMLAttributes, type ButtonHTMLAttributes, type TextareaHTMLAttributes, type SelectHTMLAttributes, type FormHTMLAttributes, type AnchorHTMLAttributes, type SVGProps, type ComponentPropsWithoutRef } from 'react';
import { Accordion as RAccordion, Dialog as RDialog, DropdownMenu as RDropdown, Popover as RPopover, Tabs as RTabs, Tooltip as RTooltip, Checkbox as RCheckbox, Switch as RSwitch } from 'radix-ui';
import { cx, useControllable } from '../internal/utils.js';
import { ThemeContext, PortalScope } from '../internal/theme.js';
export interface FieldProps extends HTMLAttributes<HTMLDivElement> {
    label: string;
    htmlFor: string;
    hint?: string;
    error?: string;
}
export function Field({ label, htmlFor, hint, error, className, children, ...props }: FieldProps) {
    const childProps = isValidElement(children) ? (children.props as Record<string, unknown>) : undefined;
    const resolvedId = (typeof childProps?.id === 'string' && childProps.id) ? childProps.id : htmlFor;
    const ownDescribedBy = [
        hint ? `${resolvedId}-hint` : null,
        error ? `${resolvedId}-error` : null,
    ].filter(Boolean);
    const existingDescribedBy = typeof childProps?.['aria-describedby'] === 'string' ? childProps['aria-describedby'] : undefined;
    const mergedDescribedBy = [existingDescribedBy, ...ownDescribedBy].filter(Boolean).join(' ') || undefined;

    const content = isValidElement(children)
        ? cloneElement(children as React.ReactElement<any>, {
            id: resolvedId,
            'aria-describedby': mergedDescribedBy,
            'aria-invalid': childProps?.['aria-invalid'] ?? (error ? true : undefined),
        })
        : children;

    return (
        <div {...props} className={cx('md-field', className)}>
            <label htmlFor={resolvedId}>{label}</label>
            {content}
            {hint && <p id={`${resolvedId}-hint`} className="md-muted">{hint}</p>}
            {error && <p id={`${resolvedId}-error`} className="md-error" role="alert">{error}</p>}
        </div>
    );
}
