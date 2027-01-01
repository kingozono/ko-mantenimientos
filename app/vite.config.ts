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

// Versión de la compilación (#253): commit (Cloudflare Pages da CF_PAGES_COMMIT_SHA) y fecha y hora de Madrid.
// Va dentro del JavaScript (__APP_VERSION__) y en /version.json, que la app pide sin caché para saber si hay otra.
const COMMIT = process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA || 'local'
const FECHA = new Date().toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '')
const VERSION = `${COMMIT}@${FECHA}`

function ficheroVersion(): Plugin {
  return {
    name: 'ko-mto-version',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: VERSION }) })
    },
  }
}

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(VERSION) },
  plugins: [
    ficheroVersion(),
    sinClaveDeServicio(),
    react(),
    VitePWA({
      // La app avisa cuando hay versión nueva; no recarga sola (no se pierde lo que se está escribiendo).
      registerType: 'prompt',
      includeAssets: ['icono.svg'],
      manifest: {
        name: 'SAT-KO · Servicio de Asistencia Técnica',
        short_name: 'SAT-KO',
        description: 'Servicio de Asistencia Técnica de King-Ozono',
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
        // version.json no se guarda ni se sirve desde la copia: siempre se pide a la web.
        navigateFallbackDenylist: [/^\/version\.json/],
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
    testTimeout: 30_000,   // por encima de la espera de 10 s de las pantallas (src/pruebas/preparar.ts)
    alias: { 'virtual:pwa-register/react': new URL('./src/pruebas/pwa-register-react.ts', import.meta.url).pathname },
  },
})
