'use client';
import { Fragment as ReactFragment, createContext, forwardRef, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode, type CSSProperties, type HTMLAttributes, type InputHTMLAttributes, type ButtonHTMLAttributes, type TextareaHTMLAttributes, type SelectHTMLAttributes, type FormHTMLAttributes, type AnchorHTMLAttributes, type SVGProps, type ComponentPropsWithoutRef } from 'react';
import { Accordion as RAccordion, Dialog as RDialog, DropdownMenu as RDropdown, Popover as RPopover, Tabs as RTabs, Tooltip as RTooltip, Checkbox as RCheckbox, Switch as RSwitch } from 'radix-ui';
import { cx, useControllable } from '../internal/utils.js';
import { ThemeContext, PortalScope } from '../internal/theme.js';
export interface NumberInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange'> {
    onValueChange?: (value: number | undefined) => void;
}
export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(function NumberInput({ onValueChange, onBlur, min, max, className, ...props }, ref) {
    const toNumericBound = (v: number | string | undefined): number | undefined => {
        if (v === undefined || v === '') return undefined;
        const n = Number(v);
        return Number.isFinite(n) ? n : undefined;
    };
    return (
        <input
            {...props}
            ref={ref}
            type="number"
            min={min}
            max={max}
            className={cx('md-input', className)}
            onChange={e => {
                if (e.target.value === '') {
                    onValueChange?.(undefined);
                    return;
                }
                const parsed = e.target.valueAsNumber;
                if (Number.isFinite(parsed)) {
                    onValueChange?.(parsed);
                }
            }}
            onBlur={e => {
                onBlur?.(e);
                if (e.target.value === '') return;
                const parsed = e.target.valueAsNumber;
                if (!Number.isFinite(parsed)) return;
                const minNum = toNumericBound(min);
                const maxNum = toNumericBound(max);
                let clamped = parsed;
                if (minNum !== undefined && clamped < minNum) clamped = minNum;
                if (maxNum !== undefined && clamped > maxNum) clamped = maxNum;
                if (clamped !== parsed) {
                    onValueChange?.(clamped);
                }
            }}
        />
    );
});
