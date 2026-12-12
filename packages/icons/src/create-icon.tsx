'use client';
// La couleur vient du contrôle parent pour préserver le contraste et ses états.
// Note : ce fichier n'utilise volontairement aucune syntaxe JSX, uniquement
// `createElement`. Avec JSX, la compilation (automatic runtime) émettrait un
// import de `react/jsx-runtime` dans `dist/create-icon.js` ; ce sous-chemin se
// résout mal depuis les consommateurs qui lient le package via `file:` (ex.
// build Vite/Rolldown de `apps/vibe` en CI : « failed to resolve import
// "react/jsx-runtime" »). `react` seul, en pair dependency, suffit ici.
import { createElement, forwardRef, useId, type SVGProps } from 'react';
export type IconNode = readonly (readonly [
    string,
    Readonly<Record<string, string | number>>
])[];
export interface IconProps extends SVGProps<SVGSVGElement> {
    /** Base viewBox is 0 0 24 24; native props can override it. Size accepts CSS units. */
    size?: number | string;
    title?: string;
    /** Keep strokes fixed in screen units during CSS/SVG scaling. */
    absoluteStrokeWidth?: boolean;
}
export function createIcon(displayName: string, nodes: IconNode) {
    const Icon = forwardRef<SVGSVGElement, IconProps>(function Icon({ size = 24, title, absoluteStrokeWidth = false, children, strokeWidth = 1.5, color, style, ...props }, ref) {
        const generated = useId();
        const titleId = `${generated}-title`;
        const cleanTitle = typeof title === 'string' ? title.trim() : undefined;
        const {
            role: explicitRole,
            'aria-hidden': explicitAriaHidden,
            'aria-label': rawAriaLabel,
            'aria-labelledby': rawAriaLabelledBy,
            ...restProps
        } = props;
        const cleanAriaLabel = typeof rawAriaLabel === 'string' ? rawAriaLabel.trim() || undefined : rawAriaLabel;
        const cleanAriaLabelledBy = typeof rawAriaLabelledBy === 'string' ? rawAriaLabelledBy.trim() || undefined : rawAriaLabelledBy;
        const resolvedAriaLabelledBy = cleanAriaLabelledBy ?? (cleanTitle ? titleId : undefined);
        const labelled = Boolean(cleanTitle || cleanAriaLabel || cleanAriaLabelledBy);
        const resolvedRole = explicitRole ?? (labelled ? 'img' : undefined);
        const resolvedAriaHidden = explicitAriaHidden !== undefined ? explicitAriaHidden : (labelled ? undefined : true);
        return createElement('svg', {
            xmlns: 'http://www.w3.org/2000/svg',
            width: size,
            height: size,
            viewBox: '0 0 24 24',
            fill: 'none',
            color,
            style,
            stroke: 'currentColor',
            strokeWidth,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
            focusable: 'false',
            ...restProps,
            ...(cleanAriaLabel ? { 'aria-label': cleanAriaLabel } : {}),
            ...(resolvedAriaLabelledBy ? { 'aria-labelledby': resolvedAriaLabelledBy } : {}),
            ...(resolvedRole ? { role: resolvedRole } : {}),
            ...(resolvedAriaHidden !== undefined ? { 'aria-hidden': resolvedAriaHidden } : {}),
            ref,
        }, cleanTitle ? createElement('title', { id: titleId }, cleanTitle) : null, nodes.map(([tag, attrs], index) => createElement(tag, { ...attrs, ...(absoluteStrokeWidth ? { vectorEffect: 'non-scaling-stroke' } : {}), key: index })), children);
    });
    Icon.displayName = displayName;
    return Icon;
}
