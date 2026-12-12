export interface TagInputProps {
    value: readonly string[];
    onValueChange: (tags: string[]) => void;
    label: string;
    placeholder?: string;
    disabled?: boolean;
    maxTags?: number;
    className?: string;
}
export declare function TagInput({ value, onValueChange, label, placeholder, disabled, maxTags, className }: TagInputProps): import("react").JSX.Element;
