import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const DEV_API_TARGET =
  process.env.VITE_DEV_PROXY_TARGET || 'http://127.0.0.1:3001';

// https://vite.dev/config/
export default defineConfig({
  css: {
    // Sans configuration explicite, Vite cherche un fichier PostCSS en remontant
    // depuis apps/vibe et charge le postcss.config.mjs de la racine du dépôt.
    // Ce dernier tente de charger '@tailwindcss/postcss' (utilisé par Next.js),
    // qui n'est pas installé dans apps/vibe (qui utilise @tailwindcss/vite).
    // Déclarer postcss inline avec plugins: [] isole apps/vibe.
    postcss: { plugins: [] },
  },
  plugins: [
    react(),
    tailwindcss(),
  ],
  resolve: {
    // Sous pnpm, les dépendances transitives (ex. react-router pour
    // react-router-dom) et les pairs des paquets file: (@mdevs/icons,
    // @mdevs/ui) vivent dans le store virtuel (.pnpm/). Déréférencer les
    // symlinks est indispensable pour que Rolldown les résolve depuis
    // leur chemin réel, comme `preserveSymlinks: false` dans tsconfig.app.json.
    dedupe: ['react', 'react-dom'],
    preserveSymlinks: false,
  },
  server: {
    port: 3000,
    // Le proxy local pointe vers le serveur Next.js local en développement.
    strictPort: true,
    proxy: {
      '/api': {
        target: DEV_API_TARGET,
        changeOrigin: true,
      },
      '/v1': {
        target: DEV_API_TARGET,
        changeOrigin: true,
      },
      '/vibe': {
        target: DEV_API_TARGET,
        changeOrigin: true,
      },
    },
  },
})
