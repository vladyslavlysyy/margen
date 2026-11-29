import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import pkg from './package.json' with { type: 'json' }

// La app vive en https://vladyslavlysyy.github.io/margen/
// IMPORTANTE: no cambiar `base` una vez en uso: los datos pertenecen a esta dirección.
export default defineConfig({
  base: '/margen/',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/*.png', 'icons/*.svg'],
      manifest: {
        id: '/margen/',
        name: 'Margen',
        short_name: 'Margen',
        description: 'Tu margen para gastar, claro cada día.',
        lang: 'es',
        dir: 'ltr',
        start_url: '/margen/',
        scope: '/margen/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#14161A',
        theme_color: '#14161A',
        categories: ['finance', 'productivity'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        navigateFallback: '/margen/index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  build: { chunkSizeWarningLimit: 900 },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
