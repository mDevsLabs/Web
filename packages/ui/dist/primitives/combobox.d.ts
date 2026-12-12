import { type HTMLAttributes } from 'react';
export interface ComboboxProps extends HTMLAttributes<HTMLDivElement> {
    label: string;
    options: readonly {
        value: string;
        label: string;
        disabled?: boolean;
    }[];
    value: string;
    onValueChange: (value: string) => void;
    disabled?: boolean;
    placeholder?: string;
    emptyMessage?: string;
    invalid?: boolean;
    error?: string;
    clearable?: boolean;
}
export declare function Combobox({ label, options, value, onValueChange, disabled, placeholder, emptyMessage, invalid, error, clearable, className, ...props }: ComboboxProps): import("react").JSX.Element;
