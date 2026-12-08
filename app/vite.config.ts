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
        // El simulador del técnico (#271) es solo de administración y pesa (Postgres en el navegador):
        // no se guarda en la caché de los móviles ni la página del marco cae en index.html.
        globIgnores: ['**/marco-simulador.html', '**/assets/simulador-*', '**/*.wasm', '**/*.data'],
        navigateFallback: '/index.html',
        // version.json no se guarda ni se sirve desde la copia: siempre se pide a la web.
        navigateFallbackDenylist: [/^\/version\.json/, /^\/marco-simulador/],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  server: { port: 5173, strictPort: true, fs: { allow: ['..'] } },   // el simulador lee ../supabase/migrations
  // Simulador del técnico (#271): segunda página (el marco del móvil). PGlite no se preempaqueta (lleva su wasm).
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  build: {
    rollupOptions: {
      input: { main: new URL('./index.html', import.meta.url).pathname, simulador: new URL('./marco-simulador.html', import.meta.url).pathname },
      output: {
        // Solo los trozos que son ENTEROS del simulador llevan el prefijo (y quedan fuera de la caché de los móviles).
        chunkFileNames: (c) => (c.moduleIds.some((m) => /\/src\/simulador\/|@electric-sql\/pglite|\/supabase\/migrations\//.test(m)) && c.moduleIds.every((m) => m.startsWith('\0') || /\/src\/simulador\/|@electric-sql\/pglite|\/supabase\/migrations\//.test(m))
          ? 'assets/simulador-[name]-[hash].js' : 'assets/[name]-[hash].js'),
        entryFileNames: (c) => (c.name === 'simulador' ? 'assets/simulador-[name]-[hash].js' : 'assets/[name]-[hash].js'),
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/pruebas/preparar.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
    alias: { 'virtual:pwa-register/react': new URL('./src/pruebas/pwa-register-react.ts', import.meta.url).pathname },
  },
})
