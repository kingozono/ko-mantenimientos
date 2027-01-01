// Mapa de Planes SAT (22/12/2026) con datos ficticios 9001: cifras, cumplido, mapa de provincias (métrica, comunidad o
// provincia, clic en una provincia y su resumen), tabla alternativa y botón de salidas. Sin datos reales.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { HOY_MAPA, tablasMapaFicticias } from '../pruebas/mapaSatFicticio'
import { CRITERIO_FACTURACION } from './MapaSat'
import { ESCALA, SIN_DATOS } from '../lib/mapaSat'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function Direccion() {
  const l = useLocation()
  return <output data-testid="direccion">{l.pathname}{l.search}</output>
}

function montar(ruta = '/mapa-sat', rol = 'oficina', falla?: string) {
  const f = clienteFalso({ sesionInicial: true, tablas: tablasMapaFicticias(), perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  if (falla) {
    const original = f.from.getMockImplementation()!
    f.from.mockImplementation((t: string) => (t === falla ? consultaFalsa([], 'permiso denegado') : original(t)) as never)
  }
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /><Direccion /></MemoryRouter>)
  return f
}
const cifra = (clave: string) => document.querySelector(`[data-cifra="${clave}"]`)
const sinEspacios = (s: string | null | undefined) => (s ?? '').replace(/\s/g, ' ')

describe('Mapa de Planes SAT', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${HOY_MAPA}T10:00:00+01:00`) })
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it.each(['oficina', 'administracion'])('%s: título, cifras de la cartera, criterio de facturación y planes sin importe', async (rol) => {
    montar('/mapa-sat', rol)
    expect(await screen.findByRole('heading', { level: 1, name: 'Mapa de Planes SAT' })).toBeInTheDocument()
    await screen.findByText('Cartera de planes')
    const valores = Object.fromEntries(['clientes', 'centros', 'planes', 'equipos', 'zonas', 'facturacion']
      .map((c) => [c, sinEspacios(cifra(c)?.querySelector('dd')?.textContent)]))
    expect(valores).toEqual({ clientes: '3', centros: '6', planes: '6', equipos: '11', zonas: '4', facturacion: '320 €' })
    expect(screen.getByText(/Estimación anual sin IVA/)).toHaveTextContent(CRITERIO_FACTURACION)
    expect(screen.getByText('3 planes sin importe conocido (no suman).')).toBeInTheDocument()
    expect(screen.getByText('1 centro sin código postal válido')).toBeInTheDocument()
  })

  it('cumplido hasta hoy: % del año, vencidos, próximos 30 días y P1, cada uno a Planes SAT con su filtro', async () => {
    montar()
    await screen.findByText('Cumplido hasta hoy · 2026')
    expect(cifra('cumplido')).toHaveTextContent('40 %')
    expect(screen.getByText('2 de 5 planes con el servicio del año hecho')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Cumplido 2026 por planes' })).toHaveAttribute('aria-valuenow', '40')
    // Por servicios (administración, 22/12): 3 de 6 servicios que tocaban → 50 %, con su barra.
    expect(cifra('cumplido-servicios')).toHaveTextContent('50 %')
    expect(screen.getByText('3 de 6 servicios que tocaban en 2026')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Cumplido 2026 por servicios' })).toHaveAttribute('aria-valuenow', '50')
    expect(cifra('vencidos')).toHaveTextContent('2 vencidos y 1 más a recuperar')
    expect(cifra('vencidos')).toHaveAttribute('href', '/vencimientos?estado=VENCIDO')
    expect(cifra('proximos')).toHaveTextContent(/^2 vencen en los próximos 30 días$/)
    expect(cifra('proximos')).toHaveAttribute('href', '/vencimientos?dias=30')
    expect(cifra('p1')).toHaveTextContent(/^2 P1 pendientes$/)
    expect(cifra('p1')).toHaveAttribute('href', '/vencimientos?prioridad=P1')
  })

  it('«Preparar salida» lleva a preparar una salida (sin filtros que esa pantalla no admite)', async () => {
    montar('/mapa-sat?mapa=1&sel=48')
    await screen.findByRole('heading', { name: 'Mapa de Planes SAT' })
    const boton = within(document.querySelector('.cp-cabecera') as HTMLElement).getByRole('link', { name: 'Preparar salida' })
    expect(boton).toHaveAttribute('href', '/salidas/nueva')
    await userEvent.click(boton)
    await waitFor(() => expect(screen.getByTestId('direccion')).toHaveTextContent(/^\/salidas\/nueva$/))
  })

  it('«Mapa» abre el mapa de provincias con la métrica elegida, la leyenda y la tabla alternativa', async () => {
    montar()
    const boton = await screen.findByRole('button', { name: 'Mapa' })
    expect(boton).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('group', { name: /Mapa de España/ })).toBeNull()
    await userEvent.click(boton)
    expect(screen.getByRole('button', { name: 'Ocultar mapa' })).toHaveAttribute('aria-expanded', 'true')
    const mapa = await screen.findByRole('group', { name: /Mapa de España por provincias: Centros/ })
    // Contorno completo: 52 provincias que se pueden pulsar (Gibraltar, de fondo).
    expect(within(mapa).getAllByRole('button')).toHaveLength(52)
    const bizkaia = within(mapa).getByRole('button', { name: 'Bizkaia: 2 (centros)' })
    expect(bizkaia).toHaveAttribute('fill', ESCALA[4])
    expect(within(mapa).getByRole('button', { name: 'Gipuzkoa: 1 (centros)' })).toHaveAttribute('fill', ESCALA[2])
    expect(within(mapa).getByRole('button', { name: 'Sevilla: 0 (centros)' })).toHaveAttribute('fill', SIN_DATOS)
    expect(screen.getByText('Contorno: © Instituto Geográfico Nacional (CC BY 4.0), paquete es-atlas. Canarias, recolocada.')).toBeInTheDocument()
    expect(screen.getByLabelText('Leyenda del mapa')).toHaveTextContent('Sin datos')
    // Tabla alternativa: provincias con planes y todas las métricas.
    const tabla = screen.getByRole('table', { name: /Los mismos datos del mapa/ })
    const filas = within(tabla).getAllByRole('row').map((f) => [...f.querySelectorAll('th, td')].map((c) => sinEspacios(c.textContent)).join(' | '))
    expect(filas).toEqual([
      'Provincia | Centros | Clientes | Planes | Equipos | Facturación estimada | Vencidos | Cumplido % (planes) | Cumplido % (servicios)',
      'Araba/Álava | 1 | 1 | 1 | 0 | 0 € | 0 | 100 % | 100 %',
      'Bizkaia | 2 | 1 | 2 | 7 | 200 € | 1 | 50 % | 50 %',
      'Gipuzkoa | 1 | 1 | 1 | 3 | 120 € | 1 | 0 % | 50 %',
      'Madrid | 1 | 1 | 1 | 0 | 0 € | 0 | — | —',
    ])
    // Otra métrica: facturación estimada.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Métrica' }), 'facturacion')
    expect(screen.getByTestId('direccion')).toHaveTextContent('metrica=facturacion')
    expect(within(mapa).getByRole('button', { name: /^Bizkaia: 200\s€ \(facturación estimada\)$/ })).toHaveAttribute('fill', ESCALA[4])
    expect(within(mapa).getByRole('button', { name: /^Gipuzkoa: 120\s€/ })).toHaveAttribute('fill', ESCALA[2])
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Métrica' }), 'cumplido')
    expect(within(mapa).getByRole('button', { name: 'Araba/Álava: 100 % (cumplido % (planes))' })).toHaveAttribute('fill', ESCALA[4])
    expect(within(mapa).getByRole('button', { name: 'Gipuzkoa: 0 % (cumplido % (planes))' })).toHaveAttribute('fill', ESCALA[0])
    expect(within(mapa).getByRole('button', { name: 'Madrid: — (cumplido % (planes))' })).toHaveAttribute('fill', SIN_DATOS)
    // Métrica nueva: cumplido por servicios.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Métrica' }), 'cumplido_servicios')
    expect(screen.getByTestId('direccion')).toHaveTextContent('metrica=cumplido_servicios')
    expect(within(mapa).getByRole('button', { name: 'Gipuzkoa: 50 % (cumplido % (servicios))' })).toHaveAttribute('fill', ESCALA[2])
    expect(within(mapa).getByRole('button', { name: 'Araba/Álava: 100 % (cumplido % (servicios))' })).toHaveAttribute('fill', ESCALA[4])
    expect(within(mapa).getByRole('button', { name: 'Madrid: — (cumplido % (servicios))' })).toHaveAttribute('fill', SIN_DATOS)
  })

  it('clic en una provincia: su resumen, sus zonas con sus centros y el enlace a Planes SAT filtrado', async () => {
    montar('/mapa-sat?mapa=1')
    const mapa = await screen.findByRole('group', { name: /Mapa de España/ })
    await userEvent.click(within(mapa).getByRole('button', { name: /^Bizkaia:/ }))
    expect(screen.getByTestId('direccion')).toHaveTextContent('sel=48')
    expect(within(mapa).getByRole('button', { name: /^Bizkaia:/ })).toHaveAttribute('aria-pressed', 'true')
    const ficha = screen.getByRole('heading', { level: 3, name: 'Bizkaia' }).parentElement!
    expect(within(ficha).getByText('Facturación estimada').nextElementSibling).toHaveTextContent(/200\s€/)
    expect(within(ficha).getByText('Cumplido (planes)').nextElementSibling).toHaveTextContent('50 %')
    expect(within(ficha).getByText('Cumplido (servicios)').nextElementSibling).toHaveTextContent('50 % · 1 de 2')
    expect(within(ficha).getByRole('heading', { level: 4 })).toHaveTextContent('Zonas de reparto (2)')
    expect(within(ficha).getByText(/Sector ficticio uno/).closest('details')).toHaveTextContent('Centro ficticio 01 · Cliente ficticio A')
    expect(within(ficha).getByRole('link', { name: 'Ver sus planes en Planes SAT' })).toHaveAttribute('href', '/vencimientos?cp=48')
    expect(within(ficha).getByRole('link', { name: 'Elegir planes para una salida' })).toHaveAttribute('href', '/vencimientos?cp=48&orden=zona')
    // Con el teclado, otra provincia; volver a pulsar la misma la suelta.
    fireEvent.keyDown(within(mapa).getByRole('button', { name: /^Gipuzkoa:/ }), { key: 'Enter' })
    expect(screen.getByRole('heading', { level: 3, name: 'Gipuzkoa' })).toBeInTheDocument()
    await userEvent.click(within(mapa).getByRole('button', { name: /^Gipuzkoa:/ }))
    expect(document.querySelector('.mapa-sat-resumen h3')).toBeNull()
    // Una provincia sin planes lo dice.
    await userEvent.click(within(mapa).getByRole('button', { name: /^Sevilla:/ }))
    expect(screen.getByText(/sin planes activos/)).toHaveTextContent('Sevilla: sin planes activos.')
    // Desde la tabla alternativa también se elige.
    await userEvent.click(within(screen.getByRole('table')).getByRole('button', { name: 'Madrid' }))
    expect(screen.getByRole('heading', { level: 3, name: 'Madrid' })).toBeInTheDocument()
  })

  it('P1 de Codex: «Ver sus planes» abre Planes SAT con los mismos planes del mapa (por CP), también sin zona de reparto', async () => {
    montar('/mapa-sat?mapa=1&sel=28')
    const ficha = (await screen.findByRole('heading', { level: 3, name: 'Madrid' })).parentElement!
    await userEvent.click(within(ficha).getByRole('link', { name: 'Ver sus planes en Planes SAT' }))
    expect(await screen.findByText(/Solo los centros con código postal de Madrid/)).toBeInTheDocument()
    // El centro de Madrid no tiene zona de reparto: con ?zona= se perdía; con ?cp= sale.
    await screen.findByText('9001-05-01')
    for (const otro of ['9001-01-01', '9001-02-01', '9001-03-01', '9001-04-01', '9001-06-01']) expect(screen.queryByText(otro)).toBeNull()
  })

  it('P1 de Codex: Bizkaia por CP deja fuera el centro con zona 48 pero sin código postal válido', async () => {
    montar('/vencimientos?cp=48')
    await screen.findByText('9001-01-01')
    expect(screen.getByText('9001-02-01')).toBeInTheDocument()
    expect(screen.queryByText('9001-06-01')).toBeNull()   // zona 48.01, CP vacío: no es de Bizkaia en el mapa
    expect(screen.queryByText('9001-03-01')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Quitar este filtro' }))
    expect(await screen.findByText('9001-06-01')).toBeInTheDocument()
  })

  it('segmentación por comunidad autónoma: el mapa, la tabla y el enlace juntan sus provincias', async () => {
    montar('/mapa-sat?mapa=1&sel=48')
    await screen.findByRole('group', { name: /por provincias/ })
    await userEvent.click(screen.getByRole('radio', { name: 'Comunidad autónoma' }))
    const mapa = await screen.findByRole('group', { name: /Mapa de España por comunidades autónomas: Centros/ })
    expect(screen.getByTestId('direccion')).not.toHaveTextContent('sel=')   // al cambiar de nivel, sin elegida
    expect(within(mapa).getAllByRole('button')).toHaveLength(19)
    await userEvent.click(within(mapa).getByRole('button', { name: 'País Vasco: 4 (centros)' }))
    const ficha = screen.getByRole('heading', { level: 3, name: 'País Vasco' }).parentElement!
    expect(within(ficha).getByText('Clientes').nextElementSibling).toHaveTextContent('3')
    expect(within(ficha).getByRole('link', { name: 'Ver sus planes en Planes SAT' })).toHaveAttribute('href', '/vencimientos?cp=01,20,48')
    expect(within(screen.getByRole('table')).getAllByRole('row').slice(1).map((f) => f.querySelector('th')?.textContent))
      .toEqual(['Comunidad de Madrid', 'País Vasco'])
  })

  it('si una lectura falla, lo dice (nunca ceros) y se puede reintentar', async () => {
    montar('/mapa-sat', 'oficina', 'albaranes')
    expect(await screen.findByRole('alert')).toHaveTextContent('No se han podido leer los planes: albaranes: permiso denegado')
    expect(cifra('facturacion')).toBeNull()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })

  it('el técnico no entra', async () => {
    montar('/mapa-sat', 'tecnico')
    expect(await screen.findByRole('heading', { level: 1, name: 'Solo para la oficina' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1, name: 'Mapa de Planes SAT' })).toBeNull()
  })
})
