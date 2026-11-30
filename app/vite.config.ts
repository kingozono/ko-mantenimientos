/// <reference types="vitest/config" />
// KO-MTO · Web (oficina en PC, técnico en Android). Repositorio público: sin datos ni claves.
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { esClaveDeServicio } from './src/lib/claves.ts'

// Vite copia las variables VITE_* dentro del JavaScript que descarga el navegador.
// Si la clave es la de servicio, se para ANTES de servir o compilar: nunca llega al navegador.
function sinClaveDeServicio(): Plugin {
  return {
    name: 'ko-mto-sin-clave-de-servicio',
    enforce: 'pre',
    config(_, { mode }) {
      const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env }
      if (esClaveDeServicio(env.VITE_SUPABASE_ANON_KEY ?? '')) {
        throw new Error(
          'VITE_SUPABASE_ANON_KEY es la clave de servicio (service_role / sb_secret_). ' +
            'No se sirve ni se compila la web con ella: pon la clave pública (anon / publishable).',
        )
      }
    },
  }
}

export default defineConfig({
  plugins: [
    sinClaveDeServicio(),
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
        globPatterns: ['**/*.{html,js,css,svg,png,webmanifest,woff2}'],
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
