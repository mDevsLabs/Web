import { type ReactNode } from 'react';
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
export declare function DropdownMenu({ trigger, items, label, open, defaultOpen, onOpenChange, side, align, sideOffset, container }: DropdownMenuProps): import("react").JSX.Element;
