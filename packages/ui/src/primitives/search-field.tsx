'use client';
import { Fragment as ReactFragment, createContext, forwardRef, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode, type CSSProperties, type HTMLAttributes, type InputHTMLAttributes, type ButtonHTMLAttributes, type TextareaHTMLAttributes, type SelectHTMLAttributes, type FormHTMLAttributes, type AnchorHTMLAttributes, type SVGProps, type ComponentPropsWithoutRef } from 'react';
import { Accordion as RAccordion, Dialog as RDialog, DropdownMenu as RDropdown, Popover as RPopover, Tabs as RTabs, Tooltip as RTooltip, Checkbox as RCheckbox, Switch as RSwitch } from 'radix-ui';
import { cx, useControllable } from '../internal/utils.js';
import { ThemeContext, PortalScope } from '../internal/theme.js';
export interface SearchFieldProps extends Omit<HTMLAttributes<HTMLDivElement>, 'onSubmit'> {
    label: string;
    value: string;
    onValueChange: (value: string) => void;
    onSearch: (query: string) => void;
    pending?: boolean;
    placeholder?: string;
}
/**
 * Champ de recherche avec ses deux actions.
 *
 * Les boutons restent HORS du `<label>` : un élément interactif dans un label
 * déclenche aussi l'action du label, donc un clic sur « Rechercher » volait le
 * focus du champ avant d'envoyer la requête. Le label ne désigne que l'input.
 */
export function SearchField({ label, value, onValueChange, onSearch, pending = false, placeholder = 'Rechercher…', className, ...props }: SearchFieldProps) { const id = useId(); const input = useRef<HTMLInputElement>(null); return <div {...props} className={className}><form role="search" aria-label={label} onSubmit={event => { event.preventDefault(); if (!pending)
    onSearch(value.trim()); }}><div className="md-field"><label htmlFor={id}>{label}</label><span className="md-input-group"><input ref={input} id={id} className="md-input" type="search" value={value} placeholder={placeholder} disabled={pending} onChange={event => onValueChange(event.target.value)}/><button type="submit" className="md-button" disabled={pending}>Rechercher</button>{value && <button type="button" className="md-button md-button-ghost" disabled={pending} aria-label="Effacer la recherche" onClick={() => { onValueChange(''); input.current?.focus(); }}>Effacer</button>}</span></div></form></div>; }
