// 23/12/2026 (administración): menú lateral del PC contraíble con las 3 rayas (solo iconos) y apartados plegables con
// icono, nombre y flecha. El móvil y la barra del técnico no cambian. Repositorio público: sin datos.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { CLAVE_CONTRAIDO, CLAVE_PLEGADOS, Marco } from './Marco'

const comoPc = (pc: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: pc && q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
const montar = (ruta = '/', props: { oficina?: boolean; tecnico?: boolean; campo?: boolean } = { oficina: true }) =>
  render(<MemoryRouter initialEntries={[ruta]}><Marco {...props} /></MemoryRouter>)
const nav = () => screen.getByRole('navigation', { name: 'Principal' })

describe('PC · menú lateral contraíble y apartados plegables', () => {
  beforeEach(() => { window.localStorage.clear(); comoPc(true) })
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); window.localStorage.clear() })

  it('las 3 rayas contraen el menú a solo iconos (con su nombre) y lo vuelven a expandir', async () => {
    const { container } = montar('/trabajos')
    const rayas = screen.getByRole('button', { name: 'Contraer menú' })
    expect(rayas).toHaveAttribute('aria-expanded', 'true')
    expect(rayas).toHaveAttribute('aria-controls', 'menu-lateral')
    expect(nav()).toHaveAttribute('id', 'menu-lateral')
    await userEvent.click(rayas)
    expect(rayas).toHaveAttribute('aria-expanded', 'false')
    expect(rayas).toHaveAccessibleName('Expandir menú')
    expect(container.querySelector('.marco')).toHaveClass('menu-contraido')
    // Sin textos visibles en el menú: cada icono se nombra con aria-label.
    expect(nav().textContent).toBe('')
    expect(nav().querySelectorAll('.menu-grupo')).toHaveLength(0)
    const grupos = within(nav()).getAllByRole('button')
    expect(grupos.map((b) => b.getAttribute('aria-label'))).toEqual(['Planificar', 'Seguir', 'Facturar', 'Configurar'])
    for (const b of grupos) { expect(b).toHaveAttribute('aria-expanded', 'false'); expect(b.querySelector('svg')).not.toBeNull() }
    expect(grupos.map((b) => b.querySelector('svg')!.getAttribute('data-icono'))).toEqual(['planificar', 'seguir', 'facturar', 'configurar'])
    // Las entradas sueltas (Panel…) siguen como enlaces, solo con su icono.
    const panel = within(nav()).getByRole('link', { name: 'Panel' })
    expect(panel.textContent).toBe('')
    expect(panel.querySelector('svg')).not.toBeNull()
    // El apartado de la pantalla actual se marca.
    expect(within(nav()).getByRole('button', { name: 'Seguir' })).toHaveClass('active')
    // Al pasar el ratón sale su nombre.
    await userEvent.hover(within(nav()).getByRole('button', { name: 'Facturar' }))
    expect(screen.getByText('Facturar', { selector: '.nota-contraido' })).toBeInTheDocument()
    // Los accesos rápidos también quedan en icono con su nombre.
    expect(screen.getByRole('link', { name: 'Preparar salida' }).textContent).toBe('')
    expect(window.localStorage.getItem(CLAVE_CONTRAIDO)).toBe('1')
    await userEvent.click(rayas)
    expect(rayas).toHaveAttribute('aria-expanded', 'true')
    expect(rayas).toHaveAccessibleName('Contraer menú')
    expect(within(nav()).getByRole('button', { name: 'Seguir' })).toHaveClass('menu-grupo')
    expect(within(nav()).getByRole('link', { name: 'Trabajos' })).toBeInTheDocument()
    expect(window.localStorage.getItem(CLAVE_CONTRAIDO)).toBe('0')
  })

  it('con el menú contraído, pulsar el icono de un apartado lo despliega con ese apartado abierto y el foco en su título', async () => {
    window.localStorage.setItem(CLAVE_PLEGADOS, JSON.stringify(['facturar']))
    window.localStorage.setItem(CLAVE_CONTRAIDO, '1')
    montar('/')
    await userEvent.click(within(nav()).getByRole('button', { name: 'Facturar' }))
    const facturar = within(nav()).getByRole('button', { name: 'Facturar' })
    expect(facturar).toHaveClass('menu-grupo')
    expect(facturar).toHaveAttribute('aria-expanded', 'true')
    expect(within(nav()).getByRole('link', { name: 'Pedidos' })).toBeInTheDocument()
    expect(facturar).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Contraer menú' })).toHaveAttribute('aria-expanded', 'true')
    expect(JSON.parse(window.localStorage.getItem(CLAVE_PLEGADOS)!)).toEqual([])
  })

  it('cada apartado: icono, nombre y flecha; se pliega y despliega solo ese; el de la pantalla actual sale abierto', async () => {
    window.localStorage.setItem(CLAVE_PLEGADOS, JSON.stringify(['seguir', 'planificar']))
    montar('/trabajos')
    const seguir = within(nav()).getByRole('button', { name: 'Seguir' })
    const planificar = within(nav()).getByRole('button', { name: 'Planificar' })
    // Seguir contiene /trabajos: abierto aunque estuviera guardado como plegado. Planificar, plegado.
    expect(seguir).toHaveAttribute('aria-expanded', 'true')
    expect(planificar).toHaveAttribute('aria-expanded', 'false')
    expect([...seguir.querySelectorAll('svg')].map((s) => s.getAttribute('data-icono'))).toEqual(['seguir', 'flecha'])
    expect(seguir.textContent).toBe('Seguir')
    await userEvent.click(planificar)
    expect(planificar).toHaveAttribute('aria-expanded', 'true')
    expect(seguir).toHaveAttribute('aria-expanded', 'true')
    expect(within(nav()).getByRole('button', { name: 'Configurar' })).toHaveAttribute('aria-expanded', 'true')
    await userEvent.click(seguir)
    expect(seguir).toHaveAttribute('aria-expanded', 'false')
    expect(planificar).toHaveAttribute('aria-expanded', 'true')
  })

  it('con el teclado: Tab llega a las 3 rayas y Enter contrae; en la columna se llega a cada icono', async () => {
    montar('/')
    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'Contraer menú' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(screen.getByRole('button', { name: 'Expandir menú' })).toHaveFocus()
    await userEvent.tab()
    expect(screen.getByRole('link', { name: 'Preparar salida' })).toHaveFocus()
    expect(screen.getByText('Preparar salida', { selector: '.nota-contraido' })).toBeInTheDocument()
  })

  it('se recuerda contraído en otra visita', () => {
    window.localStorage.setItem(CLAVE_CONTRAIDO, '1')
    montar('/')
    expect(screen.getByRole('button', { name: 'Expandir menú' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('si el almacenamiento falla: expandido, sin errores, y se puede contraer igual (solo en esta visita)', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('sin almacenamiento') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('sin almacenamiento') })
    montar('/trabajos')
    const rayas = screen.getByRole('button', { name: 'Contraer menú' })
    expect(rayas).toHaveAttribute('aria-expanded', 'true')
    expect(within(nav()).getByRole('button', { name: 'Seguir' })).toHaveAttribute('aria-expanded', 'true')
    await userEvent.click(rayas)
    expect(rayas).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('fuera del PC no cambia nada', () => {
  beforeEach(() => { window.localStorage.setItem(CLAVE_CONTRAIDO, '1'); comoPc(false) })
  afterEach(() => { vi.unstubAllGlobals(); window.localStorage.clear() })

  it('oficina en pantalla estrecha: sin 3 rayas ni menú contraído, aunque se guardara contraído', () => {
    const { container } = montar('/')
    expect(screen.queryByRole('button', { name: /menú$/ })).toBeNull()
    expect(container.querySelector('.marco')).not.toHaveClass('menu-contraido')
    expect(within(nav()).getByRole('link', { name: 'Trabajos' })).toHaveTextContent('Trabajos')
  })

  it('técnico en el móvil: su barra inferior de siempre, sin 3 rayas', () => {
    const { container } = montar('/ruta', { tecnico: true })
    expect(screen.queryByRole('button', { name: /menú$/ })).toBeNull()
    expect(container.querySelector('.marco')).toHaveClass('con-barra')
    expect(container.querySelector('.marco')).not.toHaveClass('menu-contraido')
    expect(within(nav()).getAllByRole('link').map((a) => a.textContent)).toEqual(['Ruta', 'Trabajos', 'Equipos', 'Más'])
  })

  it('técnico en el PC: su menú de siempre, sin 3 rayas', () => {
    comoPc(true)
    montar('/ruta', { tecnico: true })
    expect(screen.queryByRole('button', { name: /menú$/ })).toBeNull()
  })
})

describe('Texto de guía de los apartados (23/12)', () => {
  it('cada apartado del PC tiene su texto de guía', async () => {
    const { AYUDA_GRUPO } = await import('./Marco')
    for (const g of ['planificar', 'seguir', 'facturar', 'configurar']) expect(AYUDA_GRUPO[g]?.length).toBeGreaterThan(20)
  })
})
