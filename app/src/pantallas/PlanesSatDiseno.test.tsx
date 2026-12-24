// Planes SAT con el diseño nuevo (24/12/2026): lo que se ve de cada plan y las normas de los estilos. Datos ficticios (9001).
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { CENTROS, VISTA, ZONAS } from '../pruebas/vencimientosFicticios'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const PLANES = [
  { id: '9001-01-01', fecha_programada: '2027-01-10', cantidad_prevista: 3 },
  { id: '9001-01-02', fecha_programada: '2026-12-01', cantidad_prevista: 2 },   // vencido, con la visita ya pasada
  { id: '9001-02-01', fecha_programada: null, cantidad_prevista: null },
]
function montar(planes: unknown[], otras: object = {}) {
  const f = clienteFalso({ sesionInicial: true, ...otras, tablas: { v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS, planes } } as never)
  render(<MemoryRouter initialEntries={['/vencimientos']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
}
const celda = (plan: string, etiqueta: string) =>
  within(screen.getByRole('link', { name: plan }).closest('tr')!).getAllByRole('cell').find((c) => c.getAttribute('data-etiqueta') === etiqueta)!

describe('Planes SAT · lo que se ve de cada plan', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-12T10:00:00Z')) })
  afterEach(() => { vi.useRealTimers() })

  it('equipos previstos y fecha de visita en la lista; sin dato, se dice y no se inventa', async () => {
    montar(PLANES)
    await screen.findByText('6 planes')
    await vi.waitFor(() => expect(celda('9001-01-01', 'Equipos')).toHaveTextContent(/^3$/))
    expect(celda('9001-01-01', 'Visita')).toHaveTextContent('10/01/2027en 29 días')
    expect(celda('9001-02-01', 'Equipos')).toHaveTextContent(/^—$/)
    expect(celda('9001-02-01', 'Visita')).toHaveTextContent('Sin fecha')
    // Vencido: en rojo y con palabras. Visita pasada de un plan vencido: avisada.
    expect(celda('9001-01-02', 'Vence').querySelector('.ps-vencido')).toHaveTextContent(/hace \d+ días?/)
    expect(celda('9001-01-02', 'Visita').querySelector('.ps-visita-pasada')).toHaveTextContent('01/12/2026ya pasó')
    expect(celda('9001-02-01', 'Vence').querySelector('.ps-vencido')).toBeNull()
  })

  it('si no se pueden leer los equipos, la lista sale igual y se dice', async () => {
    montar(PLANES, { sinColumna: { tabla: 'planes', columna: 'cantidad_prevista' } })
    expect(await screen.findByText(/No se ha podido leer cuántos equipos tiene cada plan/)).toBeInTheDocument()
    expect(screen.getByText('6 planes')).toBeInTheDocument()
    expect(celda('9001-01-01', 'Equipos')).toHaveTextContent(/^—$/)
  })

  it('en el mes, los planes salen antes que las sugerencias', async () => {
    const centros = CENTROS.map((c) => (c.id === 2 ? { ...c, zona_codigo: '48.01.02' } : c))
    const planes = [{ id: '9001-01-01', fecha_programada: '2027-04-20', cantidad_prevista: 2 }, { id: '9001-02-02', fecha_programada: null, cantidad_prevista: 1 }]
    const f = clienteFalso({ sesionInicial: true, tablas: { v_vencimientos: VISTA, centros, zonas: ZONAS, planes } } as never)
    render(<MemoryRouter initialEntries={['/vencimientos?vista=meses&anio=2027&periodo=3']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
    const sug = await screen.findByRole('list', { name: 'Sugerencias por zona' })
    const mes = screen.getByRole('region', { name: 'Planes de Abril 2027' })
    expect(mes.compareDocumentPosition(sug) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('Planes SAT · estilos', () => {
  it.each(['planes-sat', 'vencimientos', 'borradores-fechas'])('%s.css: colores solo con variables y el paso del ratón, solo con ratón (#634)', (hoja) => {
    const css = readFileSync(`src/estilos/${hoja}.css`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\("[^"]*"\)/g, '')
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i)
    // Fuera de los bloques @media de ratón (o de los que lo anulan en táctil) no queda ningún :hover.
    let resto = css
    for (let i = resto.search(/@media \((?:hover|pointer)/); i >= 0; i = resto.search(/@media \((?:hover|pointer)/)) {
      let n = 0, j = resto.indexOf('{', i)
      do { if (resto[j] === '{') n++; else if (resto[j] === '}') n--; j++ } while (n > 0)
      resto = resto.slice(0, i) + resto.slice(j)
    }
    expect(resto).not.toContain(':hover')
  })
})
