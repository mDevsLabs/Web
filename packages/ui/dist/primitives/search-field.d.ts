import { type HTMLAttributes } from 'react';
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
export declare function SearchField({ label, value, onValueChange, onSearch, pending, placeholder, className, ...props }: SearchFieldProps): import("react").JSX.Element;
