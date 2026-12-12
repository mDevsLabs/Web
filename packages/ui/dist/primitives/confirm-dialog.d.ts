import { type ReactNode } from 'react';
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
export declare function ConfirmDialog({ title, description, trigger, onConfirm, confirmLabel, cancelLabel, tone, loading, container, className, ...props }: ConfirmDialogProps): import("react").JSX.Element;
