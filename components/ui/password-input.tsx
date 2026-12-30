"use client";

import { EyeIcon, EyeOffIcon } from "@mdevs/icons";
import type * as React from "react";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { MdevsIsland } from "@/components/ui/mdevs-island";
import { cn } from "@/lib/utils";

type PasswordInputProps = Omit<React.ComponentProps<"input">, "type"> & {
  /** Utilise un `<input>` natif stylé (ex. `field-input`) plutôt que `<Input>` Radix/Mdevs. */
  native?: boolean;
  wrapperClassName?: string;
};

/**
 * Champ mot de passe / secret avec bouton de visibilité (afficher/masquer),
 * accessible et cohérent avec le design achromatique mAI en clair et sombre.
 */
export function PasswordInput({
  className,
  disabled,
  native = false,
  wrapperClassName,
  ...props
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <MdevsIsland>
      <div className={cn("relative w-full", wrapperClassName)}>
        {native ? (
          <input
            {...props}
            className={cn("md-input pr-9", className)}
            disabled={disabled}
            type={visible ? "text" : "password"}
          />
        ) : (
          <Input
            {...props}
            className={cn("pr-9", className)}
            disabled={disabled}
            type={visible ? "text" : "password"}
          />
        )}
        <button
          aria-label={
            visible ? "Masquer le mot de passe" : "Afficher le mot de passe"
          }
          aria-pressed={visible}
          className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50"
          disabled={disabled}
          onClick={() => setVisible((prev) => !prev)}
          tabIndex={-1}
          type="button"
        >
          {visible ? (
            <EyeOffIcon className="size-4" />
          ) : (
            <EyeIcon className="size-4" />
          )}
        </button>
      </div>
    </MdevsIsland>
  );
}
