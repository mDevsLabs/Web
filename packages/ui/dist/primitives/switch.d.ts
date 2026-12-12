import { type ComponentPropsWithoutRef } from 'react';
import { Switch as RSwitch } from 'radix-ui';
export interface SwitchProps extends ComponentPropsWithoutRef<typeof RSwitch.Root> {
    label: string;
}
export declare const Switch: import("react").ForwardRefExoticComponent<SwitchProps & import("react").RefAttributes<HTMLButtonElement>>;
