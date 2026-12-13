import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const origen = 'http://127.0.0.1:5199'
const navegador = await chromium.launch({ executablePath: '/usr/bin/google-chrome' })
const inesperadas = []
try {
  for (const [rol, ancho, enlaces] of [
    ['oficina', 1440, ['Inicio', 'Equipos']],
    ['administracion', 1440, ['Inicio', 'Equipos', 'Taller']],
    ['tecnico', 390, ['Ruta del día', 'Equipos', 'Taller']],
  ]) {
    const contexto = await navegador.newContext({ viewport: { width: ancho, height: 900 }, serviceWorkers: 'block' })
    try {
      await contexto.route('**/*', ruta => {
        const url = new URL(ruta.request().url())
        if (url.origin === origen) return ruta.continue()
        inesperadas.push(url.origin)
        return ruta.abort()
      })
      const pagina = await contexto.newPage()
      const destino = new URL('/arnes/index.html', origen)
      destino.searchParams.set('rol', rol)
      await pagina.goto(destino.href, { timeout: 15000 })
      const nav = pagina.getByRole('navigation', { name: 'Principal' })
      for (const enlace of enlaces) await nav.getByRole('link', { name: enlace, exact: true }).waitFor({ timeout: 10000 })
      await nav.getByRole('link', { name: 'Equipos', exact: true }).click()
      await pagina.getByRole('heading', { name: 'Equipos', exact: true }).waitFor({ timeout: 10000 })
      if (rol !== 'tecnico') {
        // La serie se pinta dentro del nombre completo, no como texto independiente.
        const equipo = pagina.getByRole('cell', { name: 'Generador ficticio F · nº KO-00007', exact: true })
        await equipo.waitFor({ timeout: 10000 })
        assert.equal(await equipo.count(), 1, 'Debe aparecer una sola fila para el equipo ficticio')
      }
      console.log(`OK: ${rol} · ${ancho} px · ${rol === 'tecnico' ? 'navegación' : 'navegación y equipo ficticio'}`)
    } finally { await contexto.close() }
  }
  assert.deepEqual(inesperadas, [], 'No se admiten solicitudes de red ajenas al arnés')
} finally { await navegador.close() }
