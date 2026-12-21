// Preparar salida, mejoras pedidas por administración el 21/12: ayudas, centro y lugar, arrastrar, pospuestos,
// trabajos de mantenimiento abiertos y aviso «sin trabajo abierto». Datos ficticios 9001.
import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { T1, tablasSalida } from '../pruebas/salidaFicticia'
import { AYUDA } from './EditarSalida'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
type Tablas = Record<string, Record<string, unknown>[]>

function montar(tablas: Tablas, ruta = '/salidas/nueva', rol = 'administracion') {
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
const listaParadas = () => screen.getAllByRole('listitem').filter((li) => li.getAttribute('aria-label')?.startsWith('Parada '))
const planDe = (li: HTMLElement) => li.textContent?.match(/9001-\d\d-\d\d/)?.[0]
const paradaG = (id: number, salida_id: number, orden: number, plan_id: string, extra: Record<string, unknown> = {}) =>
  ({ id, salida_id, orden, plan_id, trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'PENDIENTE', cita_hora: null, notas: null, planes: null, ...extra })

function salida7(paradas: Record<string, unknown>[], extra: Partial<Tablas> = {}): Tablas {
  const t = tablasSalida({ salidas: [{ id: 7, fecha: '2026-12-22', tecnico_id: T1, estado: 'PREPARADA', notas: null }], paradas }) as unknown as Tablas
  t.centros = [1, 2, 3].map((id) => ({ id, nombre: `Centro ficticio 0${id}`, poblacion: `Municipio ficticio ${id}`, zona_codigo: `99.0${id}`,
    clientes: { nombre: 'Cliente ficticio 9001' } }))
  return { ...t, ...extra } as Tablas
}

describe('Preparar salida · ayudas y orden de uso (21/12)', () => {
  it('«Guardar borrador» y «Salida decidida» con su ayuda; todos los botones tienen ayuda; se explica el orden de uso', async () => {
    montar(salida7([paradaG(70, 7, 1, '9001-03-01', { trabajo_id: 11, accion: 'ENTREGA' }), paradaG(71, 7, 2, '9001-01-01')]), '/salidas/7')
    const decidida = await screen.findByRole('button', { name: 'Salida decidida' })
    expect(decidida).toHaveAttribute('title', AYUDA.decidida)
    expect(decidida).toHaveAttribute('title', 'Guarda y confirma la salida para el técnico; los trabajos no cambian hasta que el técnico registra cada parada')
    expect(screen.getByRole('button', { name: 'Guardar borrador' })).toHaveAttribute('title', 'Guarda la salida como borrador; se puede seguir cambiando')
    expect(screen.queryByRole('button', { name: 'Preparar salida' })).toBeNull()
    const orden = screen.getByLabelText('Orden de uso')
    expect(orden).toHaveTextContent('Guardar borrador → Confirmar visitas (llamar a los clientes) → Salida decidida')
    expect(within(orden).getByRole('link', { name: 'Confirmar visitas' })).toHaveAttribute('href', '/llamadas')
    const seccion = document.querySelector('section.editar-salida') as HTMLElement
    for (const b of within(seccion).getAllByRole('button')) expect(b.getAttribute('title'), b.textContent ?? '').toBeTruthy()
    for (const a of seccion.querySelectorAll('a.boton')) expect(a.getAttribute('title')).toBeTruthy()
  })
  // El acceso «Preparar salida» del panel (abrir la pantalla) sigue igual: lo comprueba PanelPc.test.tsx.
})

describe('Preparar salida · centro, población y zona (21/12)', () => {
  it('el centro va en negrita delante del cliente; población y zona junto a las flechas', async () => {
    montar(salida7([paradaG(70, 7, 1, '9001-01-01'), paradaG(71, 7, 2, '9001-02-01', { accion: 'MANTENIMIENTO_CENTRO' })]), '/salidas/7')
    await waitFor(() => expect(listaParadas()).toHaveLength(2))
    const [p1] = listaParadas()
    const centro = within(p1).getByText('Centro ficticio 01')
    expect(centro.tagName).toBe('STRONG')
    expect(p1.textContent!.indexOf('Centro ficticio 01')).toBeLessThan(p1.textContent!.indexOf('Cliente ficticio 9001'))
    const lugar = p1.querySelector('.parada-orden .parada-lugar') as HTMLElement
    expect(within(lugar).getByText('Municipio ficticio 1')).toHaveClass('parada-poblacion')
    expect(within(lugar).getByText('Zona 99.01')).toHaveClass('parada-zona')
    expect(p1.querySelector('.parada-orden .parada-mover')).not.toBeNull()
  })

  it('sin la agenda, toma centro, población y zona de la parada guardada', async () => {
    const t = salida7([paradaG(70, 7, 1, '9001-09-01', { planes: { centros: { nombre: 'Centro ficticio 09', poblacion: 'Municipio ficticio 9', zona_codigo: '99.09.01', clientes: { nombre: 'Cliente ficticio 9001' } } } })])
    montar(t, '/salidas/7')
    await waitFor(() => expect(listaParadas()).toHaveLength(1))
    expect(within(listaParadas()[0]).getByText('Centro ficticio 09').tagName).toBe('STRONG')
    expect(within(listaParadas()[0]).getByText('Municipio ficticio 9')).toBeInTheDocument()
    expect(within(listaParadas()[0]).getByText('Zona 99.09')).toBeInTheDocument()
  })
})

describe('Preparar salida · arrastrar paradas (21/12)', () => {
  it('con el ratón: soltar la 3.ª sobre la 1.ª la pone primera; con el teclado, flecha arriba sube; se guarda en ese orden', async () => {
    const t = salida7([paradaG(70, 7, 1, '9001-01-01'), paradaG(71, 7, 2, '9001-02-01'), paradaG(72, 7, 3, '9001-03-01')])
    montar(t, '/salidas/7')
    await waitFor(() => expect(listaParadas()).toHaveLength(3))
    const asa = within(listaParadas()[2]).getByRole('button', { name: 'Mover parada 3' })
    expect(asa).toHaveAttribute('draggable', 'true')
    expect(asa).toHaveAttribute('title', AYUDA.arrastrar)
    const datos = { setData: () => {}, getData: () => '', effectAllowed: '' }
    fireEvent.dragStart(asa, { dataTransfer: datos })
    fireEvent.dragOver(listaParadas()[0], { dataTransfer: datos })
    expect(listaParadas()[0]).toHaveClass('destino-arrastre')
    fireEvent.drop(listaParadas()[0], { dataTransfer: datos })
    expect(listaParadas().map(planDe)).toEqual(['9001-03-01', '9001-01-01', '9001-02-01'])

    const u = userEvent.setup()
    within(listaParadas()[2]).getByRole('button', { name: 'Mover parada 3' }).focus()
    await u.keyboard('{ArrowUp}')
    expect(listaParadas().map(planDe)).toEqual(['9001-03-01', '9001-02-01', '9001-01-01'])
    await u.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Salida guardada.'))
    expect([...t.paradas].sort((a, b) => Number(a.orden) - Number(b.orden)).map((p) => p.plan_id)).toEqual(['9001-03-01', '9001-02-01', '9001-01-01'])
  })
})

describe('Preparar salida · pospuestos (21/12)', () => {
  function tablas() {
    const t = salida7([paradaG(70, 7, 1, '9001-03-01', { trabajo_id: 11, accion: 'ENTREGA' })])
    t.salidas.push(
      { id: 5, fecha: '2026-12-01', tecnico_id: T1, estado: 'CERRADA', notas: null },
      { id: 6, fecha: '2026-12-05', tecnico_id: T1, estado: 'CONFIRMADA', notas: null },
      { id: 4, fecha: '2026-11-20', tecnico_id: T1, estado: 'ANULADA', notas: null },
    )
    t.paradas.push(
      // Pospuesta sin volver a ninguna salida: sale.
      paradaG(50, 5, 1, '9001-02-01', { accion: 'MANTENIMIENTO_CENTRO', confirmacion: 'APLAZADA', trabajo_id: 12, notas: 'Centro cerrado' }),
      // Pospuesta que ya está en la salida 6 (posterior): no sale.
      paradaG(51, 5, 2, '9001-01-01', { confirmacion: 'APLAZADA' }),
      paradaG(60, 6, 1, '9001-01-01'),
      // Aplazada en una salida anulada: no sale.
      paradaG(40, 4, 1, '9001-05-01', { confirmacion: 'APLAZADA' }),
    )
    return t
  }

  it('lista solo las aplazadas sin salida posterior y «Añadir» la pone con la misma acción y su trabajo abierto', async () => {
    const t = tablas()
    montar(t, '/salidas/7', 'oficina')
    const bloque = await screen.findByRole('region', { name: 'Pospuestos' })
    const filas = within(bloque).getAllByRole('listitem')
    expect(filas).toHaveLength(1)
    expect(filas[0]).toHaveTextContent('9001-02-01')
    expect(filas[0]).toHaveTextContent('aplazada en la salida 5 (2026-12-01)')
    expect(within(filas[0]).getByRole('button', { name: 'Añadir' })).toHaveAttribute('title', AYUDA.anadirPospuesto)
    const u = userEvent.setup()
    await u.click(within(filas[0]).getByRole('button', { name: 'Añadir' }))
    await waitFor(() => expect(listaParadas()).toHaveLength(2))
    expect(within(listaParadas()[1]).getByLabelText('Acción')).toHaveValue('MANTENIMIENTO_CENTRO')
    expect(listaParadas()[1]).toHaveTextContent('trabajo 12')
    expect(screen.queryByRole('region', { name: 'Pospuestos' })).toBeNull()      // ya está en esta salida
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeEnabled())
    await u.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() => expect(t.paradas.filter((p) => p.salida_id === 7)).toHaveLength(2))
    expect(t.paradas.find((p) => p.salida_id === 7 && p.plan_id === '9001-02-01')).toMatchObject({ accion: 'MANTENIMIENTO_CENTRO', trabajo_id: 12, orden: 2, parada_origen_id: 50 })
  })

  it('el trabajo de la pospuesta que ya no está abierto no se enlaza', async () => {
    const t = tablas()
    t.trabajos = [{ id: 11, plan_id: '9001-03-01', estado: 'ABIERTO' }, { id: 12, plan_id: '9001-02-01', estado: 'CERRADO' }]
    montar(t, '/salidas/7')
    const bloque = await screen.findByRole('region', { name: 'Pospuestos' })
    expect(within(bloque).getByRole('listitem')).not.toHaveTextContent('trabajo 12')
    await userEvent.setup().click(within(bloque).getByRole('button', { name: 'Añadir' }))
    await waitFor(() => expect(listaParadas()).toHaveLength(2))
    expect(listaParadas()[1]).not.toHaveTextContent('trabajo 12')
  })
})

describe('Preparar salida · trabajos de mantenimiento abiertos (21/12)', () => {
  function tablas() {
    const t = salida7([paradaG(70, 7, 1, '9001-03-01', { trabajo_id: 11, accion: 'ENTREGA' })])
    t.trabajos = [
      { id: 11, plan_id: '9001-03-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', donde_se_hace: 'TALLER' },   // por entregar: no se repite
      { id: 12, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', donde_se_hace: 'TALLER' },   // equipos en el cliente
      { id: 13, plan_id: '9001-02-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', donde_se_hace: 'CENTRO' },   // en el centro
      { id: 14, plan_id: '9001-04-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', donde_se_hace: 'CENTRO' },   // ya en la salida 6
      { id: 15, plan_id: '9001-05-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', donde_se_hace: 'TALLER' },   // todo en el taller
      { id: 16, plan_id: '9001-06-01', tipo: 'REPARACION', estado: 'ABIERTO', donde_se_hace: 'TALLER' },      // no es mantenimiento
    ]
    t.trabajo_equipos = [
      { trabajo_id: 11, situacion: 'TERMINADO', cantidad: 2, anulado: false },
      { trabajo_id: 12, situacion: 'EN_CLIENTE', cantidad: 3, anulado: false },
      { trabajo_id: 15, situacion: 'EN_TALLER', cantidad: 1, anulado: false },
    ]
    t.salidas.push({ id: 6, fecha: '2026-12-21', tecnico_id: T1, estado: 'CONFIRMADA', notas: null })
    t.paradas.push(paradaG(60, 6, 1, '9001-04-01', { trabajo_id: 14, accion: 'MANTENIMIENTO_CENTRO' }))
    return t
  }

  it('lista los abiertos que no están en ninguna salida pendiente, con la acción que toca, y los añade enlazados', async () => {
    const t = tablas()
    montar(t, '/salidas/7', 'oficina')
    const bloque = await screen.findByRole('region', { name: 'Trabajos de mantenimiento abiertos' })
    const filas = within(bloque).getAllByRole('listitem')
    expect(filas.map((li) => li.textContent?.match(/trabajo (\d+)/)?.[1])).toEqual(['12', '13'])
    expect(filas[0]).toHaveTextContent('3 equipos siguen en el cliente')
    expect(within(filas[0]).getByRole('button', { name: 'Añadir · Recogida' })).toHaveAttribute('title', AYUDA.anadirTrabajo)
    expect(within(filas[1]).getByRole('button', { name: 'Añadir · Mantenimiento en el centro' })).toBeInTheDocument()
    const u = userEvent.setup()
    await u.click(within(filas[0]).getByRole('button', { name: 'Añadir · Recogida' }))
    await u.click(within(screen.getByRole('region', { name: 'Trabajos de mantenimiento abiertos' })).getByRole('button', { name: 'Añadir · Mantenimiento en el centro' }))
    await waitFor(() => expect(listaParadas()).toHaveLength(3))
    expect(screen.queryByRole('region', { name: 'Trabajos de mantenimiento abiertos' })).toBeNull()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeEnabled())
    await u.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() => expect(t.paradas.filter((p) => p.salida_id === 7)).toHaveLength(3))
    expect(t.paradas.filter((p) => p.salida_id === 7).map((p) => [p.plan_id, p.trabajo_id, p.accion])).toEqual([
      ['9001-03-01', 11, 'ENTREGA'], ['9001-01-01', 12, 'RECOGIDA'], ['9001-02-01', 13, 'MANTENIMIENTO_CENTRO'],
    ])
  })

  it('en una salida cerrada no hay bloques para añadir', async () => {
    const t = tablas()
    t.salidas[0].estado = 'CERRADA'
    montar(t, '/salidas/7')
    await screen.findByRole('heading', { name: /Salida 7/ })
    await waitFor(() => expect(listaParadas()).toHaveLength(1))
    expect(screen.queryByRole('region', { name: 'Trabajos de mantenimiento abiertos' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Pospuestos' })).toBeNull()
  })
})

describe('Preparar salida · aviso «sin trabajo abierto» (21/12)', () => {
  it('avisa en la parada y, al pulsar «Salida decidida», pide confirmación sin bloquear', async () => {
    // 9001-02-01 no tiene trabajo abierto; 9001-03-01 (trabajo 11) sí.
    const t = salida7([paradaG(70, 7, 1, '9001-03-01', { trabajo_id: 11, accion: 'ENTREGA' }), paradaG(71, 7, 2, '9001-02-01')])
    montar(t, '/salidas/7')
    await waitFor(() => expect(listaParadas()).toHaveLength(2))
    expect(await within(listaParadas()[1]).findByText('Sin trabajo abierto: el técnico no podrá registrar la recogida.')).toBeInTheDocument()
    expect(within(listaParadas()[0]).queryByText(/Sin trabajo abierto/)).toBeNull()
    const u = userEvent.setup()
    await u.click(screen.getByRole('button', { name: 'Salida decidida' }))
    const dialogo = screen.getByRole('alertdialog', { name: 'Confirmar salida decidida' })
    expect(dialogo).toHaveTextContent('Hay 1 parada de recogida o entrega sin trabajo abierto')
    expect(dialogo).toHaveTextContent('9001-02-01')
    await u.click(within(dialogo).getByRole('button', { name: 'Volver' }))
    expect(t.salidas[0].estado).toBe('PREPARADA')
    await u.click(screen.getByRole('button', { name: 'Salida decidida' }))
    await u.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Decidir igualmente' }))
    await waitFor(() => expect(t.salidas[0].estado).toBe('CONFIRMADA'))
  })

  it('cambiar la acción a «en el centro» quita el aviso', async () => {
    montar(salida7([paradaG(71, 7, 1, '9001-02-01')]), '/salidas/7')
    await waitFor(() => expect(listaParadas()).toHaveLength(1))
    expect(await within(listaParadas()[0]).findByText(/Sin trabajo abierto/)).toBeInTheDocument()
    await userEvent.selectOptions(within(listaParadas()[0]).getByLabelText('Acción'), 'MANTENIMIENTO_CENTRO')
    expect(within(listaParadas()[0]).queryByText(/Sin trabajo abierto/)).toBeNull()
  })
})
