'use client';
import { Fragment as ReactFragment, createContext, forwardRef, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode, type CSSProperties, type HTMLAttributes, type InputHTMLAttributes, type ButtonHTMLAttributes, type TextareaHTMLAttributes, type SelectHTMLAttributes, type FormHTMLAttributes, type AnchorHTMLAttributes, type SVGProps, type ComponentPropsWithoutRef } from 'react';
import { Accordion as RAccordion, Dialog as RDialog, DropdownMenu as RDropdown, Popover as RPopover, Tabs as RTabs, Tooltip as RTooltip, Checkbox as RCheckbox, Switch as RSwitch } from 'radix-ui';
import { cx, useControllable } from '../internal/utils.js';
import { ThemeContext, PortalScope } from '../internal/theme.js';
export interface ThemeProviderProps extends HTMLAttributes<HTMLDivElement> {
    theme?: 'light' | 'dark' | 'system';
    variant?: 'liquid-glass' | 'chatgpt';
    accent?: string;
    radius?: string;
    glass?: boolean;
}
export const ThemeProvider = forwardRef<HTMLDivElement, ThemeProviderProps>(function ThemeProvider({ theme = 'system', variant = 'liquid-glass', accent, radius, glass = true, className, style, ...props }, ref) {
    const variables = useMemo(
        () => Object.fromEntries(Object.entries(style ?? {}).filter(([key]) => key.startsWith('--'))),
        [style]
    );
    const value = useMemo(
        () => ({ theme, variant, accent, radius, glass, variables }),
        [theme, variant, accent, radius, glass, variables]
    );
    return (
        <ThemeContext.Provider value={value}>
            <div
                {...props}
                ref={ref}
                className={cx('md-root', className)}
                data-md-theme={theme}
                data-md-glass={glass ? 'on' : 'off'}
                data-md-variant={variant}
                style={{ ...style, ...(accent ? { '--md-accent': accent } : {}), ...(radius ? { '--md-radius': radius } : {}) } as CSSProperties}
            />
        </ThemeContext.Provider>
    );
});
