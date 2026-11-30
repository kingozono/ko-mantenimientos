/// <reference types="vitest/config" />
// KO-MTO · Web (oficina en PC, técnico en Android). Repositorio público: sin datos ni claves.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // La app avisa cuando hay versión nueva; no recarga sola (no se pierde lo que se está escribiendo).
      registerType: 'prompt',
      includeAssets: ['icono.svg'],
      manifest: {
        name: 'KO-MTO · Mantenimientos',
        short_name: 'KO-MTO',
        description: 'Mantenimientos de equipos de ozono',
        lang: 'es',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#ffffff',
        theme_color: '#0f5c63',
        icons: [
          { src: '/icono-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icono-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icono-512-mascara.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Solo la app (HTML, JS, CSS, iconos). Los datos de Supabase NUNCA se guardan en la caché
        // del navegador: no hay runtimeCaching. La cola sin conexión es otro encargo (#32).
        globPatterns: ['**/*.{html,js,css,svg,png,webmanifest}'],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  server: { port: 5173, strictPort: true },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/pruebas/preparar.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
    alias: { 'virtual:pwa-register/react': new URL('./src/pruebas/pwa-register-react.ts', import.meta.url).pathname },
  },
})
