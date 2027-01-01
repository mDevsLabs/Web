import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Configuration Capacitor — distribution native mAI Vibe (SEC-18 / SEC-26 / Q9).
 *
 * Par défaut (Q9 : option B), la distribution native Vibe est retirée jusqu'à
 * la mise en place d'une chaîne de signature store (Android/iOS) approuvée ;
 * Vibe reste distribué via l'application web.
 */
const config: CapacitorConfig = {
  // Identifiant store historique figé (ne jamais modifier : créerait une nouvelle app sur les stores).
  // `webDir: "dist"` correspond à la sortie Vite de `apps/vibe`.
  appId: 'com.mcompany.maivibe',
  appName: 'mAI Vibe',
  webDir: 'dist',
  server: {
    // Allowlist stricte de navigation (SEC-26).
    allowNavigation: ['mai-officiel.vercel.app'],
    url: 'https://mai-officiel.vercel.app/vibe',
    cleartext: false,
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
  },
  ios: {
    contentInset: 'always',
  },
};

export default config;
