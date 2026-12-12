import { type ComponentPropsWithoutRef } from 'react';
import { Checkbox as RCheckbox } from 'radix-ui';
export interface CheckboxProps extends ComponentPropsWithoutRef<typeof RCheckbox.Root> {
    label: string;
}
export declare const Checkbox: import("react").ForwardRefExoticComponent<CheckboxProps & import("react").RefAttributes<HTMLButtonElement>>;
