// Arnés local de KO-MTO (fuera del repositorio): la app real con el cliente ficticio de las pruebas y datos 9001.
// Se copia en app/arnes/ (ver PUESTA_EN_MARCHA.md) y se arranca con:  npx vite --config arnes/vite.config.ts
// No conecta con Supabase ni con ningún servicio: todo lo sirve el cliente ficticio en memoria.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({ root: new URL('..', import.meta.url).pathname, plugins: [react()],
  resolve: { alias: { vitest: new URL('./vitest-shim.ts', import.meta.url).pathname, 'virtual:pwa-register/react': new URL('./pwa-shim.ts', import.meta.url).pathname } },
  server: { port: 5199, strictPort: true, open: false, host: '127.0.0.1' } })
