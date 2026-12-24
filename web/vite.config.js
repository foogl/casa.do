import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['brand/v2/*.svg', 'brand/v2/do.ico', 'brand/v2/do-apple-180.png', 'icon-192.png'],
      manifest: {
        name: 'casa.do',
        short_name: 'casa.do',
        description: 'Haushalt, Aufgaben, Einkauf, Kalender und Homelab an einem Ort',
        lang: 'de',
        theme_color: '#13141b',
        background_color: '#13141b',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'brand/v2/do-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'brand/v2/do-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'brand/v2/do-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        importScripts: ['push-sw.js'],
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.hostname === 'cdn.jsdelivr.net',
            handler: 'CacheFirst',
            options: { cacheName: 'icons', expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 30 } },
          },
        ],
      },
    }),
  ],
  server: { proxy: { '/api': 'http://localhost:3000' } },
});
