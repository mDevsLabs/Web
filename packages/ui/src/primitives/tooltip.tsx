'use client';
import { Fragment as ReactFragment, createContext, forwardRef, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode, type CSSProperties, type HTMLAttributes, type InputHTMLAttributes, type ButtonHTMLAttributes, type TextareaHTMLAttributes, type SelectHTMLAttributes, type FormHTMLAttributes, type AnchorHTMLAttributes, type SVGProps, type ComponentPropsWithoutRef } from 'react';
import { Accordion as RAccordion, Dialog as RDialog, DropdownMenu as RDropdown, Popover as RPopover, Tabs as RTabs, Tooltip as RTooltip, Checkbox as RCheckbox, Switch as RSwitch } from 'radix-ui';
import { cx, useControllable } from '../internal/utils.js';
import { ThemeContext, PortalScope } from '../internal/theme.js';
export interface TooltipProviderProps {
    children: ReactNode;
    delayDuration?: number;
    skipDelayDuration?: number;
}
const TooltipGroupContext = createContext(false);
export function TooltipProvider({ children, delayDuration = 350, skipDelayDuration = 250 }: TooltipProviderProps) {
    return (
        <TooltipGroupContext.Provider value={true}>
            <RTooltip.Provider delayDuration={delayDuration} skipDelayDuration={skipDelayDuration}>
                {children}
            </RTooltip.Provider>
        </TooltipGroupContext.Provider>
    );
}
export interface TooltipProps {
    content: ReactNode;
    children: ReactNode;
    delayDuration?: number;
    side?: 'top' | 'right' | 'bottom' | 'left';
    container?: HTMLElement | null;
}
// Seule la flèche reçoit un remplissage ; les icônes du contenu gardent leur contour.
export function Tooltip({ content, children, delayDuration = 350, side = 'top', container }: TooltipProps) {
    const inGroup = useContext(TooltipGroupContext);
    const root = (
        <RTooltip.Root delayDuration={delayDuration}>
            <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
            <RTooltip.Portal container={container}>
                <PortalScope>
                    <RTooltip.Content className="md-tooltip" side={side} sideOffset={8}>
                        {content}
                        <RTooltip.Arrow className="md-tooltip-arrow" />
                    </RTooltip.Content>
                </PortalScope>
            </RTooltip.Portal>
        </RTooltip.Root>
    );
    return inGroup ? root : <RTooltip.Provider delayDuration={delayDuration}>{root}</RTooltip.Provider>;
}
