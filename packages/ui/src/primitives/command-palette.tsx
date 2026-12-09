'use client';
import { Fragment as ReactFragment, createContext, forwardRef, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode, type CSSProperties, type HTMLAttributes, type InputHTMLAttributes, type ButtonHTMLAttributes, type TextareaHTMLAttributes, type SelectHTMLAttributes, type FormHTMLAttributes, type AnchorHTMLAttributes, type SVGProps, type ComponentPropsWithoutRef } from 'react';
import { Accordion as RAccordion, Dialog as RDialog, DropdownMenu as RDropdown, Popover as RPopover, Tabs as RTabs, Tooltip as RTooltip, Checkbox as RCheckbox, Switch as RSwitch } from 'radix-ui';
import { cx, useControllable } from '../internal/utils.js';
import { ThemeContext, PortalScope } from '../internal/theme.js';
export interface CommandItem {
    id: string;
    label: string;
    keywords?: string;
    onSelect: () => void;
}
export interface CommandPaletteProps {
    items: readonly CommandItem[];
    open?: boolean;
    defaultOpen?: boolean;
    onOpenChange?: (open: boolean) => void;
    trigger?: ReactNode;
    title?: string;
    placeholder?: string;
    emptyMessage?: string;
    container?: HTMLElement | null;
    className?: string;
}
export function CommandPalette({ items, open, defaultOpen, onOpenChange, trigger, title = 'Rechercher une action', placeholder = 'Rechercher une action…', emptyMessage = 'Aucun résultat.', container, className }: CommandPaletteProps) {
    const [query, setQuery] = useState('');
    const [active, setActive] = useState(0);
    const inputId = useId();
    const filtered = useMemo(
        () => items.filter(item => `${item.label} ${item.keywords ?? ''}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())),
        [items, query]
    );
    const safeActive = filtered.length ? Math.min(Math.max(active, 0), filtered.length - 1) : -1;
    useEffect(() => {
        if (safeActive >= 0 && typeof document !== 'undefined') {
            document.getElementById(`${inputId}-item-${safeActive}`)?.scrollIntoView({ block: 'nearest' });
        }
    }, [safeActive, inputId]);
    return (
        <RDialog.Root
            open={open}
            defaultOpen={defaultOpen}
            onOpenChange={value => {
                if (!value) {
                    setQuery('');
                    setActive(0);
                }
                onOpenChange?.(value);
            }}
        >
            {trigger && <RDialog.Trigger asChild>{trigger}</RDialog.Trigger>}
            <RDialog.Portal container={container}>
                <PortalScope>
                    <RDialog.Overlay className="md-overlay"/>
                    <RDialog.Content className={cx('md-glass md-dialog', className)} aria-describedby={undefined}>
                        <RDialog.Title>{title}</RDialog.Title>
                        <label htmlFor={inputId} className="md-sr-only">{title}</label>
                        <input
                            id={inputId}
                            autoFocus
                            className="md-input"
                            type="search"
                            placeholder={placeholder}
                            aria-activedescendant={safeActive >= 0 ? `${inputId}-item-${safeActive}` : undefined}
                            value={query}
                            onChange={e => {
                                setQuery(e.target.value);
                                setActive(0);
                            }}
                            onKeyDown={e => {
                                if (!filtered.length) return;
                                if (e.key === 'ArrowDown') {
                                    e.preventDefault();
                                    setActive(prev => (prev + 1) % filtered.length);
                                } else if (e.key === 'ArrowUp') {
                                    e.preventDefault();
                                    setActive(prev => (prev - 1 + filtered.length) % filtered.length);
                                } else if (e.key === 'Enter' && safeActive >= 0) {
                                    e.preventDefault();
                                    filtered[safeActive].onSelect();
                                    onOpenChange?.(false);
                                }
                            }}
                        />
                        <ul className="md-command-list" role="listbox" aria-label={title}>
                            {filtered.map((item, index) => (
                                <li key={item.id} id={`${inputId}-item-${index}`} role="option" aria-selected={index === safeActive} data-active={index === safeActive || undefined}>
                                    <RDialog.Close asChild>
                                        <button type="button" className="md-list-action" data-active={index === safeActive || undefined} onClick={item.onSelect}>
                                            {item.label}
                                        </button>
                                    </RDialog.Close>
                                </li>
                            ))}
                        </ul>
                        {filtered.length === 0 && <p role="status">{emptyMessage}</p>}
                        <RDialog.Close type="button" className="md-close" aria-label="Fermer">×</RDialog.Close>
                    </RDialog.Content>
                </PortalScope>
            </RDialog.Portal>
        </RDialog.Root>
    );
}
