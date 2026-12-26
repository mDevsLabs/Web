"use client";

import {
  type AuthOAuthProviderId,
  getAuthOAuthProviderMeta,
} from "@/lib/auth/oauth/providers";
import { cn } from "@/lib/utils";

/**
 * Logo officiel d'un fournisseur OAuth (réutilise `public/plugins/<id>.svg`).
 * Les marques monochromes (GitHub, Notion, Vercel) passent par le masque CSS
 * `.integration-logo` afin de suivre automatiquement le thème clair/sombre.
 */
export function OAuthProviderLogo({
  className,
  provider,
}: {
  className?: string;
  provider: AuthOAuthProviderId;
}) {
  const meta = getAuthOAuthProviderMeta(provider);
  const src = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}${meta.logoPath}`;

  if (meta.monochrome) {
    return (
      <span
        aria-hidden="true"
        className={cn("integration-logo size-4 shrink-0", className)}
        style={{
          maskImage: `url(${src})`,
          WebkitMaskImage: `url(${src})`,
        }}
      />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      alt=""
      aria-hidden="true"
      className={cn("size-4 shrink-0 object-contain", className)}
      height={16}
      src={src}
      width={16}
    />
  );
}
