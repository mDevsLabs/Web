'use client';
import { Fragment as ReactFragment, createContext, forwardRef, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode, type CSSProperties, type HTMLAttributes, type InputHTMLAttributes, type ButtonHTMLAttributes, type TextareaHTMLAttributes, type SelectHTMLAttributes, type FormHTMLAttributes, type AnchorHTMLAttributes, type SVGProps, type ComponentPropsWithoutRef } from 'react';
import { Accordion as RAccordion, Dialog as RDialog, DropdownMenu as RDropdown, Popover as RPopover, Tabs as RTabs, Tooltip as RTooltip, Checkbox as RCheckbox, Switch as RSwitch } from 'radix-ui';
import { cx, useControllable } from '../internal/utils.js';
import { ThemeContext, PortalScope } from '../internal/theme.js';
export interface DropdownMenuItem {
    id: string;
    label: string;
    onSelect?: () => void;
    disabled?: boolean;
    danger?: boolean;
    separatorBefore?: boolean;
    /**
     * Quand `false`, le menu reste ouvert après la sélection (mode commande).
     * Défaut : `true` (fermeture au clic, comportement historique).
     */
    closeOnSelect?: boolean;
}
export interface DropdownMenuProps {
    trigger: ReactNode;
    items: readonly DropdownMenuItem[];
    label: string;
    /** Ouverture courante (contrôlé). `undefined` = état géré par Radix. */
    open?: boolean;
    /** Ouverture initiale (non contrôlé). */
    defaultOpen?: boolean;
    /** Appelé à chaque changement d'ouverture, contrôlé ou non. */
    onOpenChange?: (open: boolean) => void;
    /** Côté de placement préféré. Défaut : `bottom`. */
    side?: 'top' | 'right' | 'bottom' | 'left';
    /** Alignement sur l'axe perpendiculaire. Défaut : `center`. */
    align?: 'start' | 'center' | 'end';
    /** Décalage du contenu par rapport au déclencheur, en pixels. Défaut : `8`. */
    sideOffset?: number;
    container?: HTMLElement | null;
}
export function DropdownMenu({ trigger, items, label, open, defaultOpen, onOpenChange, side = 'bottom', align = 'center', sideOffset = 8, container }: DropdownMenuProps) {
    // `open` défini => contrôlé ; sinon Radix gère l'état interne (éventuellement
    // initialisé par `defaultOpen`). On transmet les trois props telles quelles.
    const rootProps = { open, defaultOpen, onOpenChange };
    return (
        <RDropdown.Root {...rootProps}>
            <RDropdown.Trigger asChild>{trigger}</RDropdown.Trigger>
            <RDropdown.Portal container={container}>
                <PortalScope>
                    <RDropdown.Content className="md-glass md-menu" side={side} align={align} sideOffset={sideOffset} aria-label={label}>
                        {items.map(item => (
                            <ReactFragment key={item.id}>
                                {item.separatorBefore && <RDropdown.Separator className="md-separator"/>}
                                <RDropdown.Item
                                    className="md-menu-item"
                                    disabled={item.disabled}
                                    data-danger={item.danger || undefined}
                                    onSelect={(event) => {
                                        // `closeOnSelect === false` conserve l'ouverture :
                                        // on empêche la fermeture automatique de Radix.
                                        if (item.closeOnSelect === false) {
                                            event.preventDefault();
                                        }
                                        item.onSelect?.();
                                    }}
                                >
                                    {item.label}
                                </RDropdown.Item>
                            </ReactFragment>
                        ))}
                    </RDropdown.Content>
                </PortalScope>
            </RDropdown.Portal>
        </RDropdown.Root>
    );
}