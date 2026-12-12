import { type ReactNode } from 'react';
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
export declare function CommandPalette({ items, open, defaultOpen, onOpenChange, trigger, title, placeholder, emptyMessage, container, className }: CommandPaletteProps): import("react").JSX.Element;
