import type { MetadataRoute } from "next";

/**
 * Web App Manifest de l'application hôte mAI (Next.js 16 MetadataRoute).
 *
 * Couleurs alignées sur les jetons de `app/globals.css` (`--background` clair
 * oklch(0.985 0 0) ≈ #fafafa) et `app/layout.tsx` (`DARK_THEME_COLOR`
 * hsl(240deg 10% 3.92%) ≈ #09090b). Icônes dérivées de `public/logo.png`.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    background_color: "#fafafa",
    description:
      "Plateforme d'IA multi-fonction : chat, Agent autonome, Pages, mAI Search, Quizzly et Vibe.",
    display: "standalone",
    icons: [
      {
        purpose: "any",
        sizes: "192x192",
        src: "/icons/icon-192.png",
        type: "image/png",
      },
      {
        purpose: "any",
        sizes: "512x512",
        src: "/icons/icon-512.png",
        type: "image/png",
      },
      {
        purpose: "maskable",
        sizes: "512x512",
        src: "/icons/icon-512.png",
        type: "image/png",
      },
    ],
    lang: "fr",
    name: "mAI Web",
    scope: "/",
    short_name: "mAI",
    start_url: "/",
    theme_color: "#09090b",
  };
}
