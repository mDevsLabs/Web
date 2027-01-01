import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  android: {
    allowMixedContent: false,
    backgroundColor: "#0a0a0a",
  },
  // Identifiant store figé (ne jamais modifier : créerait une nouvelle app sur les stores).
  // `webDir: "www"` (distinct de `dist` côté apps/vibe car ce paquet n'utilise pas de build Vite).
  appId: "app.mai.officiel.mobile",
  appName: "mAI",
  ios: {
    backgroundColor: "#0a0a0a",
    contentInset: "always",
  },
  plugins: {
    SplashScreen: {
      backgroundColor: "#0a0a0a",
      launchShowDuration: 1500,
    },
    StatusBar: {
      backgroundColor: "#0a0a0a",
      style: "dark",
    },
  },
  // Charge directement le site – pas de serveur local nécessaire (Q2 défaut A).
  // `errorPath` affiche l'écran de secours local en français si le site est
  // injoignable au lancement ou hors-ligne (BUG-37).
  server: {
    allowNavigation: [
      "mai-officiel.vercel.app",
      "accounts.google.com",
      "github.com",
    ],
    androidScheme: "https",
    cleartext: false,
    errorPath: "offline.html",
    iosScheme: "capacitor",
    url: "https://mai-officiel.vercel.app",
  },
  webDir: "www",
};

export default config;
