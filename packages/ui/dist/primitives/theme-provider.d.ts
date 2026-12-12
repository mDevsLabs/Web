import { type HTMLAttributes } from 'react';
export interface ThemeProviderProps extends HTMLAttributes<HTMLDivElement> {
    theme?: 'light' | 'dark' | 'system';
    variant?: 'liquid-glass' | 'chatgpt';
    accent?: string;
    radius?: string;
    glass?: boolean;
}
export declare const ThemeProvider: import("react").ForwardRefExoticComponent<ThemeProviderProps & import("react").RefAttributes<HTMLDivElement>>;
