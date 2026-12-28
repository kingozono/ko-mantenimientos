import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { CENTROS, VISTA, ZONAS } from '../pruebas/vencimientosFicticios'
import { consultaFalsa } from '../pruebas/consultaFalsa'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const tablas = { v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS }

function montar(opciones: Parameters<typeof clienteFalso>[0], ruta = '/vencimientos') {
  const f = clienteFalso({ sesionInicial: true, tablas, ...opciones })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
/** Abre el filtro de selección múltiple, marca (o desmarca) esas opciones y lo cierra. */
async function marcar(u: ReturnType<typeof userEvent.setup>, etiqueta: string, ...opciones: string[]) {
  await u.click(screen.getByRole('button', { name: new RegExp(`^${etiqueta}`) }))
  const lista = screen.getByRole('group', { name: etiqueta })
  for (const o of opciones) await u.click(within(lista).getByRole('checkbox', { name: o }))
  await u.keyboard('{Escape}')
}
const planesEnPantalla = () =>
  screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')).filter((c) => c.length > 1).map((c) => c[3].textContent)   // sin las franjas de localidad

describe('Pantalla de vencimientos', () => {
  it('lista los planes ordenados por prioridad y días, leyendo la vista', async () => {
    const f = montar({})
    expect(await screen.findByText('6 planes')).toBeInTheDocument()
    expect(planesEnPantalla()).toEqual(['9001-01-02', '9001-03-01', '9001-01-01', '9001-03-02', '9001-02-02', '9001-02-01'])
    expect(f.from).toHaveBeenCalledWith('v_vencimientos')
    expect(screen.getAllByText('Reclama')).toHaveLength(1)
  })

  it('ordenar por zona o vencimiento conserva los filtros y los planes marcados (#159)', async () => {
    montar({}, '/vencimientos?prioridad=P1,P3,sin')
    expect(await screen.findByText('5 de 6 planes')).toBeInTheDocument()
    const u = userEvent.setup()
    await u.click(screen.getByRole('checkbox', { name: 'Elegir 9001-02-02' }))
    await u.selectOptions(screen.getByLabelText('Ordenar por'), 'zona')
    expect(screen.getByText('5 de 6 planes')).toBeInTheDocument()
    expect(planesEnPantalla()).toEqual(['9001-01-02', '9001-02-02', '9001-02-01', '9001-03-01', '9001-03-02'])
    expect(screen.getByRole('checkbox', { name: 'Elegir 9001-02-02' })).toBeChecked()
    // Quitar filtros no quita el orden.
    await u.click(screen.getByRole('button', { name: 'Quitar filtros' }))
    expect(await screen.findByText('6 planes')).toBeInTheDocument()
    expect(planesEnPantalla()).toEqual(['9001-01-02', '9001-01-01', '9001-02-02', '9001-02-01', '9001-03-01', '9001-03-02'])
    await u.selectOptions(screen.getByLabelText('Ordenar por'), 'vencimiento')
    expect(planesEnPantalla()).toEqual(['9001-01-02', '9001-03-01', '9001-03-02', '9001-01-01', '9001-02-02', '9001-02-01'])
    expect(screen.getByRole('checkbox', { name: 'Elegir 9001-02-02' })).toBeChecked()
    await u.selectOptions(screen.getByLabelText('Ordenar por'), 'prioridad')
    expect(planesEnPantalla()).toEqual(['9001-01-02', '9001-03-01', '9001-01-01', '9001-03-02', '9001-02-02', '9001-02-01'])
  })

  it('con una zona elegida, agrupa por localidad y aparta lo que vence dentro de más de 100 días (28/12)', async () => {
    const base = VISTA[0]
    const vista = [['9001-01-01', 1, -30, 'P2'], ['9001-02-01', 2, 5, 'P2'], ['9001-03-01', 3, 90, null], ['9001-04-01', 4, 200, null]]
      .map(([plan_id, centro_id, dias, prioridad]) => ({ ...base, plan_id, centro_id, dias, prioridad, reclama: false }))
    const c = CENTROS[0]
    const centros = [[1, 'Villaficticia'], [2, 'Puebla Ficticia'], [3, 'Villaficticia - Norte'], [4, 'Villaficticia']].map(([id, poblacion]) => ({ ...c, id, poblacion }))
    montar({ tablas: { ...tablas, v_vencimientos: vista, centros } })
    expect(await screen.findByText('4 planes')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Elegir los de Villaficticia' })).toBeNull()
    cleanup()
    montar({ tablas: { ...tablas, v_vencimientos: vista, centros } }, `/vencimientos?zona=${c.zona_codigo!.slice(0, 2)}`)
    expect(await screen.findByText('4 planes, en 2 localidades')).toBeInTheDocument()
    expect(planesEnPantalla()).toEqual(['9001-01-01', '9001-03-01', '9001-02-01'])
    const u = userEvent.setup()
    await u.click(screen.getByRole('checkbox', { name: 'Elegir los de Villaficticia' }))
    expect(screen.getByRole('button', { name: 'Preparar salida (2)' })).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Ver el que vence dentro de más de 100 días' }))
    expect(planesEnPantalla()).toEqual(['9001-01-01', '9001-03-01', '9001-04-01', '9001-02-01'])
    expect(screen.getByRole('checkbox', { name: 'Elegir 9001-04-01' })).not.toBeChecked()
  })

  it('el orden se lee de la dirección (?orden=vencimiento)', async () => {
    montar({}, '/vencimientos?orden=vencimiento')
    expect(await screen.findByText('6 planes')).toBeInTheDocument()
    expect(screen.getByLabelText('Ordenar por')).toHaveValue('vencimiento')
    expect(planesEnPantalla()).toEqual(['9001-01-02', '9001-03-01', '9001-03-02', '9001-01-01', '9001-02-02', '9001-02-01'])
  })

  it('cifras del resumen: vencidos, en 7 días, P1 y reclaman (de todos los planes, no de los filtrados)', async () => {
    montar({}, '/vencimientos?estado=AL%20D%C3%8DA')
    const resumen = await screen.findByLabelText('Resumen de vencimientos')
    const cifra = (texto: string) => within(resumen).getByText(texto).nextElementSibling?.textContent
    expect(cifra('Vencidos')).toBe('2')
    expect(cifra('Vencen en 7 días')).toBe('0')
    expect(cifra('Prioridad P1')).toBe('2')
    expect(cifra('Reclaman')).toBe('1')
  })

  it('zona: desplegable agrupado por provincia; elegir la provincia filtra todas sus zonas (árbol ficticio 99)', async () => {
    const vista = [
      { ...VISTA[0], plan_id: '9001-11-01', centro_id: 11 }, { ...VISTA[0], plan_id: '9001-12-01', centro_id: 12 },
      { ...VISTA[0], plan_id: '9001-13-01', centro_id: 13 },
    ]
    const centros = [
      { id: 11, nombre: 'Centro ficticio 11', poblacion: 'Municipio A', zona_codigo: '99.01.01', clientes: { nombre: 'Cliente ficticio' } },
      { id: 12, nombre: 'Centro ficticio 12', poblacion: 'Municipio A', zona_codigo: '99.02', clientes: { nombre: 'Cliente ficticio' } },
      { id: 13, nombre: 'Centro ficticio 13', poblacion: 'Municipio A', zona_codigo: null, clientes: { nombre: 'Cliente ficticio' } },
    ]
    const zonas = [{ codigo: '99', nombre: 'Provincia ficticia' }, { codigo: '99.01', nombre: 'Sector ficticio uno' },
      { codigo: '99.02', nombre: 'Sector ficticio dos' }]
    montar({ tablas: { v_vencimientos: vista, centros, zonas } })
    await screen.findByText('3 planes')
    const u = userEvent.setup()
    await u.click(screen.getByRole('button', { name: /^Zona/ }))
    const lista = screen.getByRole('group', { name: 'Zona' })
    const grupo = within(lista).getByRole('group', { name: '99 · Provincia ficticia' })
    expect(within(grupo).getAllByText('99 · Provincia ficticia')).toHaveLength(1)
    expect(within(grupo).getAllByRole('checkbox').map((o) => o.closest('label')!.textContent!.trim())).toEqual(
      ['99 · Provincia ficticia', '99.01 · Sector ficticio uno', '99.02 · Sector ficticio dos'])
    expect(within(lista).getByRole('checkbox', { name: 'Sin zona' })).toBeInTheDocument()
    await u.keyboard('{Escape}')
    await marcar(u, 'Zona', '99 · Provincia ficticia')
    expect(planesEnPantalla().sort()).toEqual(['9001-11-01', '9001-12-01'])
    await marcar(u, 'Zona', '99 · Provincia ficticia', '99.02 · Sector ficticio dos')
    expect(planesEnPantalla()).toEqual(['9001-12-01'])
    await marcar(u, 'Zona', '99.02 · Sector ficticio dos', 'Sin zona')
    expect(planesEnPantalla()).toEqual(['9001-13-01'])
  })

  it('filtra por estado, prioridad y zona; los filtros van en la dirección', async () => {
    montar({})
    await screen.findByText('6 planes')
    const u = userEvent.setup()
    await marcar(u, 'Estado', 'VENCIDO')
    expect(screen.getByText('2 de 6 planes')).toBeInTheDocument()
    await marcar(u, 'Zona', '48.01 · Zona ficticia uno')
    expect(planesEnPantalla()).toEqual(['9001-01-02'])
    await u.click(screen.getByRole('button', { name: 'Quitar filtros' }))
    await marcar(u, 'Prioridad', 'Sin prioridad')
    expect(planesEnPantalla()).toEqual(['9001-02-02', '9001-02-01'])
  })

  it('varios valores a la vez en cada filtro: P1 y P2, en dos zonas; el resumen y la dirección lo reflejan', async () => {
    montar({})
    await screen.findByText('6 planes')
    const u = userEvent.setup()
    await marcar(u, 'Prioridad', 'P1', 'P2')
    expect(planesEnPantalla()).toEqual(['9001-01-02', '9001-03-01', '9001-01-01'])
    expect(screen.getByRole('button', { name: /^Prioridad/ })).toHaveTextContent('P1, P2')
    await marcar(u, 'Zona', '48.01 · Zona ficticia uno', 'Sin zona')
    expect(planesEnPantalla()).toEqual(['9001-01-02', '9001-01-01', '9001-03-01'])   // por localidades
    expect(screen.getByRole('button', { name: /^Zona/ })).toHaveTextContent('48.01, Sin zona')
    await marcar(u, 'Estado', 'VENCIDO', 'PRÓXIMO', 'AL DÍA')
    expect(screen.getByRole('button', { name: /^Estado/ })).toHaveTextContent('3 estados')
    // «Todas (quitar este filtro)» deja la prioridad sin filtrar.
    await u.click(screen.getByRole('button', { name: /^Prioridad/ }))
    await u.click(screen.getByRole('button', { name: 'Todas (quitar este filtro)' }))
    expect(screen.getByRole('button', { name: /^Prioridad/ })).toHaveTextContent('Todas')
    expect(screen.getByRole('button', { name: /^Prioridad/ })).toHaveFocus()
  })

  it('abre con los filtros de la dirección (uno o varios valores)', async () => {
    montar({}, '/vencimientos?prioridad=P1')
    expect(await screen.findByText('2 de 6 planes')).toBeInTheDocument()
  })

  it('varios valores desde la dirección: ?prioridad=P1,P2', async () => {
    montar({}, '/vencimientos?prioridad=P1,P2')
    expect(await screen.findByText('3 de 6 planes')).toBeInTheDocument()
  })

  it('error de lectura: lo dice', async () => {
    montar({ errorTabla: 'permiso denegado' })
    expect(await screen.findByRole('alert')).toHaveTextContent('No se han podido leer los vencimientos: permiso denegado')
  })

  it('sin planes visibles: lo dice', async () => {
    montar({ tablas: {} })
    expect(await screen.findByText('No hay planes que puedas ver.')).toBeInTheDocument()
  })

  it('el técnico no ve la pantalla ni el enlace', async () => {
    montar({ perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true } })
    expect(await screen.findByRole('heading', { name: 'Solo para la oficina' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Planes SAT' })).not.toBeInTheDocument()
  })

  describe('casillas: Mayús + clic y «Marcar todo lo visible»', () => {
    const casilla = (id: string) => screen.getByRole('checkbox', { name: `Elegir ${id}` })
    const marcados = () => screen.getAllByRole('checkbox', { name: /^Elegir / }).filter((c) => (c as HTMLInputElement).checked)
      .map((c) => c.getAttribute('aria-label')!.slice(7))

    it('Mayús + clic marca el rango entre la última pulsada y esta; y lo desmarca igual', async () => {
      montar({})
      await screen.findByText('6 planes')
      const u = userEvent.setup()
      await u.click(casilla('9001-01-02'))
      await u.keyboard('{Shift>}')
      await u.click(casilla('9001-03-02'))
      await u.keyboard('{/Shift}')
      expect(marcados()).toEqual(['9001-01-02', '9001-03-01', '9001-01-01', '9001-03-02'])
      expect(screen.getByText('4 planes elegidos')).toBeInTheDocument()
      await u.keyboard('{Shift>}')
      await u.click(casilla('9001-03-01'))                                   // desmarca de 9001-03-02 a 9001-03-01
      await u.keyboard('{/Shift}')
      expect(marcados()).toEqual(['9001-01-02'])
      await u.click(casilla('9001-02-01'))                                   // sin Mayús, solo esa
      expect(marcados()).toEqual(['9001-01-02', '9001-02-01'])
    })

    it('«Marcar todo lo visible» respeta los filtros y no toca lo oculto; a medias se ve', async () => {
      montar({}, '/vencimientos?estado=VENCIDO')
      await screen.findByText('2 de 6 planes')
      const u = userEvent.setup()
      const todo = () => screen.getByRole('checkbox', { name: 'Marcar todo lo visible' })
      await u.click(todo())
      expect(marcados()).toEqual(['9001-01-02', '9001-03-02'])
      expect(todo()).toBeChecked()
      await u.click(screen.getByRole('button', { name: 'Quitar filtros' }))
      await screen.findByText('6 planes')
      expect(marcados()).toEqual(['9001-01-02', '9001-03-02'])               // sin filtros, siguen esas dos
      expect(todo()).not.toBeChecked()
      expect(todo()).toHaveAttribute('aria-checked', 'mixed')
      expect((todo() as HTMLInputElement).indeterminate).toBe(true)
      await u.click(todo())
      expect(marcados()).toHaveLength(6)
      await u.click(todo())
      expect(marcados()).toHaveLength(0)
    })
  })

  it('#311: indica el trabajo en marcha, dónde están los equipos y la salida; se pueden ocultar', async () => {
    const extra = {
      ...tablas,
      trabajos: [{ id: 9, plan_id: '9001-01-02', tipo: 'MANTENIMIENTO', donde_se_hace: 'TALLER', estado: 'ABIERTO' },
                 { id: 8, plan_id: '9001-02-01', tipo: 'MANTENIMIENTO', donde_se_hace: 'TALLER', estado: 'CERRADO' }],
      trabajo_equipos: [{ trabajo_id: 9, situacion: 'EN_TALLER', cantidad: 4, anulado: false },
                        { trabajo_id: 9, situacion: 'RECOGIDO', cantidad: 1, anulado: false },
                        { trabajo_id: 9, situacion: 'EN_CLIENTE', cantidad: 2, anulado: true }],
      paradas: [{ plan_id: '9001-01-02', trabajo_id: 9, confirmacion: 'CONFIRMADA', salidas: { fecha: '2026-12-12', estado: 'CONFIRMADA' } },
                { plan_id: '9001-01-02', trabajo_id: 9, confirmacion: 'APLAZADA', salidas: { fecha: '2026-12-10', estado: 'CONFIRMADA' } },
                { plan_id: '9001-01-02', trabajo_id: 9, confirmacion: 'CONFIRMADA', salidas: { fecha: '2026-12-09', estado: 'CERRADA' } }],
    }
    montar({ tablas: extra } as never)
    const u = userEvent.setup()
    const fila = (await screen.findAllByRole('row')).find((r) => r.textContent?.includes('9001-01-02'))!
    expect(within(fila).getByText('Trabajo en marcha')).toBeVisible()
    expect(fila).toHaveTextContent('Mantenimiento 9: 4 en el taller, 1 recogido, de camino al taller, en salida del 12/12')
    expect(screen.getAllByText('Trabajo en marcha')).toHaveLength(1)                 // el trabajo cerrado no cuenta
    expect(planesEnPantalla()).toContain('9001-01-02')
    await u.click(screen.getByRole('checkbox', { name: 'Ocultar los que tienen trabajo en marcha (1)' }))
    expect(planesEnPantalla()).not.toContain('9001-01-02')
    expect(planesEnPantalla().length).toBeGreaterThan(0)
  })

  describe('Tipo de SAT (#326)', () => {
    const conSat = {
      ...tablas,
      planes: [{ id: '9001-01-02', modalidad_sat: 'RUTA_TALLER' }, { id: '9001-03-01', modalidad_sat: 'RUTA_CENTRO' },
               { id: '9001-03-02', modalidad_sat: 'TALLER' }, { id: '9001-02-01', modalidad_sat: 'MENSAJERIA' },
               { id: '9001-01-01', modalidad_sat: null }, { id: '9001-02-02', modalidad_sat: null }],
    }
    it('«Todos» por defecto; cada modalidad filtra solo sus planes (Ruta Taller ≠ Ruta Centro, Mensajería ≠ Taller) y va en la dirección', async () => {
      montar({ tablas: conSat } as never)
      expect(await screen.findByText('6 planes')).toBeInTheDocument()
      const sel = screen.getByLabelText('Tipo de SAT') as HTMLSelectElement
      expect(sel).toHaveValue('')
      expect([...sel.options].map((o) => o.textContent)).toEqual(
        ['Todos', 'SAT Ruta Centro', 'SAT Ruta Taller', 'SAT Mensajería', 'SAT Taller', 'SAT Remoto', 'Sin definir'])
      const u = userEvent.setup()
      await u.selectOptions(sel, 'SAT Ruta Taller')
      expect(planesEnPantalla()).toEqual(['9001-01-02'])
      await u.selectOptions(sel, 'SAT Ruta Centro')
      expect(planesEnPantalla()).toEqual(['9001-03-01'])
      await u.selectOptions(sel, 'SAT Mensajería')
      expect(planesEnPantalla()).toEqual(['9001-02-01'])
      await u.selectOptions(sel, 'SAT Taller')
      expect(planesEnPantalla()).toEqual(['9001-03-02'])
      await u.selectOptions(sel, 'SAT Remoto')
      expect(screen.getByText('Ningún plan cumple los filtros.')).toBeInTheDocument()
      await u.selectOptions(sel, 'Sin definir')
      expect(planesEnPantalla().sort()).toEqual(['9001-01-01', '9001-02-02'])
      await u.click(screen.getByRole('button', { name: 'Quitar filtros' }))
      expect(await screen.findByText('6 planes')).toBeInTheDocument()
    })

    it('24/12: con los tipos de la base, sus nombres; uno desactivado sale solo si lo tiene algún plan', async () => {
      const T = (codigo: string, nombre: string, orden: number, activo = true) => ({ codigo, nombre, explicacion: null, donde_se_hace: 'TALLER', movimiento: 'TECNICO', orden, activo })
      montar({ tablas: { ...conSat, tipos_servicio: [T('RUTA_TALLER', 'Recogida ficticia', 2), T('PROPIO', 'Tipo propio', 1), T('TALLER', 'Con plan', 3, false), T('REMOTO', 'Sin planes', 4, false)] } } as never)
      expect(await screen.findByText('6 planes')).toBeInTheDocument()
      await screen.findByRole('option', { name: 'Tipo propio' })
      const sel = screen.getByLabelText('Tipo de SAT') as HTMLSelectElement
      expect([...sel.options].map((o) => o.textContent)).toEqual(['Todos', 'Tipo propio', 'Recogida ficticia', 'Con plan', 'Sin definir'])
      await userEvent.selectOptions(sel, 'Recogida ficticia')
      expect(planesEnPantalla()).toEqual(['9001-01-02'])
    })

    it('se combina con prioridad y reclaman desde la dirección; el resumen no cambia', async () => {
      montar({ tablas: conSat } as never, '/vencimientos?sat=RUTA_CENTRO&prioridad=P1&reclama=1')
      expect(await screen.findByText('1 de 6 planes')).toBeInTheDocument()
      expect(planesEnPantalla()).toEqual(['9001-03-01'])
      expect(screen.getByLabelText('Tipo de SAT')).toHaveValue('RUTA_CENTRO')
      // El resumen es de todos los planes, no de los filtrados: siguen 2 P1.
      expect(screen.getByLabelText('Resumen de vencimientos')).toHaveTextContent(/2\s*Prioridad P1|Prioridad P1\s*2/)
      cleanupYMontar('/vencimientos?sat=sin&prioridad=P1')
      expect(await screen.findByText('Ningún plan cumple los filtros.')).toBeInTheDocument()
    })

    it('si la base aún no guarda la modalidad, no hay filtro y la lista sale igual', async () => {
      montar({ tablas: conSat, sinColumna: { tabla: 'planes', columna: 'modalidad_sat' } } as never)
      expect(await screen.findByText('6 planes')).toBeInTheDocument()
      expect(screen.queryByLabelText('Tipo de SAT')).toBeNull()
    })

    it('sin la columna, un «?sat=» que quedó en la dirección no vacía la lista (P1 sobre 9a8567a)', async () => {
      for (const sat of ['RUTA_TALLER', 'sin']) {
        montar({ tablas: conSat, sinColumna: { tabla: 'planes', columna: 'modalidad_sat' } } as never, `/vencimientos?sat=${sat}`)
        expect(await screen.findByText('6 planes')).toBeInTheDocument()
        expect(planesEnPantalla()).toHaveLength(6)
        expect(screen.queryByLabelText('Tipo de SAT')).toBeNull()
        cleanup()
      }
    })

    function cleanupYMontar(ruta: string) { cleanup(); montar({ tablas: conSat } as never, ruta) }
  })

  it('#326: «Solo los que reclaman» va en la línea de casillas, a la derecha de «Ocultar los que tienen trabajo en marcha»', async () => {
    const extra = { ...tablas, trabajos: [{ id: 9, plan_id: '9001-01-02', tipo: 'MANTENIMIENTO', donde_se_hace: 'TALLER', estado: 'ABIERTO' }],
      trabajo_equipos: [{ trabajo_id: 9, situacion: 'EN_TALLER', cantidad: 1, anulado: false }] }
    montar({ tablas: extra } as never)
    const ocultar = await screen.findByRole('checkbox', { name: 'Ocultar los que tienen trabajo en marcha (1)' })
    const reclaman = screen.getByRole('checkbox', { name: 'Solo los que reclaman' })
    const linea = ocultar.closest('.filtros-casillas')!
    expect(linea).toBe(reclaman.closest('.filtros-casillas'))
    expect([...linea.querySelectorAll('input')]).toEqual([ocultar, reclaman])
    const u = userEvent.setup()
    await u.click(ocultar)
    await u.click(reclaman)
    expect(planesEnPantalla()).toEqual(['9001-03-01'])
  })

  it('#311: si no se pueden leer los trabajos, el listado sale como siempre, sin indicador', async () => {
    montar({})
    await screen.findAllByRole('row')
    expect(screen.queryByText('Trabajo en marcha')).toBeNull()
    expect(screen.queryByRole('checkbox', { name: /Ocultar los que tienen trabajo en marcha/ })).toBeNull()
  })

  it('#311 (P1 sobre bea6c8f): la salida se atribuye al trabajo ENLAZADO a la parada, no a otro del mismo plan', async () => {
    const extra = {
      ...tablas,
      trabajos: [{ id: 9, plan_id: '9001-01-02', tipo: 'MANTENIMIENTO', donde_se_hace: 'TALLER', estado: 'ABIERTO' },
                 { id: 10, plan_id: '9001-01-02', tipo: 'REPARACION', donde_se_hace: 'TALLER', estado: 'ABIERTO' },
                 { id: 11, plan_id: '9001-02-01', tipo: 'MANTENIMIENTO', donde_se_hace: 'TALLER', estado: 'ABIERTO' }],
      trabajo_equipos: [{ trabajo_id: 9, situacion: 'EN_TALLER', cantidad: 4, anulado: false },
                        { trabajo_id: 10, situacion: 'EN_CLIENTE', cantidad: 1, anulado: false }],
      // Solo la reparación (10) tiene parada; el plan 9001-02-01 tiene una parada SIN trabajo enlazado.
      paradas: [{ plan_id: '9001-01-02', trabajo_id: 10, confirmacion: 'CONFIRMADA', salidas: { fecha: '2026-12-12', estado: 'CONFIRMADA' } },
                { plan_id: '9001-02-01', trabajo_id: null, confirmacion: 'CONFIRMADA', salidas: { fecha: '2026-12-13', estado: 'PREPARADA' } }],
    }
    montar({ tablas: extra } as never)
    const filas = await screen.findAllByRole('row')
    const f1 = filas.find((r) => r.textContent?.includes('9001-01-02'))!
    expect(f1).toHaveTextContent('Mantenimiento 9: 4 en el taller; Reparación 10: 1 en el cliente, en salida del 12/12')
    expect(f1).not.toHaveTextContent(/Mantenimiento 9: [^;]*en salida/)            // el mantenimiento NO tiene salida
    const f2 = filas.find((r) => r.textContent?.includes('9001-02-01'))!
    expect(f2).toHaveTextContent('Mantenimiento 11; visita del plan en salida del 13/12, sin trabajo enlazado')
  })
})


describe('#337 · Agenda Planes: vistas Meses y Trimestres', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-12T10:00:00Z')) })
  afterEach(() => { vi.useRealTimers() })
  const conPlanes = {
    ...tablas,
    planes: [
      { id: '9001-01-01', fecha_programada: '2027-01-10', cantidad_prevista: 2 },  // programada: enero, no diciembre
      { id: '9001-02-02', fecha_programada: null, cantidad_prevista: null },        // estimada (mayo), sin unidades
    ],
  }

  it('menú «Agenda Planes»; Lista por defecto; Meses muestra 12 tarjetas con indicadores y desglose con enlaces', async () => {
    montar({ tablas: conPlanes } as never)
    expect(await screen.findByText('6 planes')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Planes SAT' })).toHaveAttribute('href', '/vencimientos')
    expect(screen.getByRole('button', { name: 'Lista' })).toHaveAttribute('aria-pressed', 'true')
    const u = userEvent.setup()
    await u.click(screen.getByRole('button', { name: 'Meses' }))
    await u.selectOptions(await screen.findByLabelText('Año'), '2027')
    const meses = await screen.findByRole('list', { name: 'Meses de 2027' })
    const tarjetas = within(meses).getAllByRole('button')
    expect(tarjetas).toHaveLength(12)
    expect(tarjetas[0]).toHaveTextContent('Enero')
    expect(tarjetas[0]).toHaveTextContent(/Centros\s*1/)
    expect(tarjetas[0]).toHaveTextContent(/Equipos\s*2/)
    expect(tarjetas[0]).toHaveTextContent(/Importe previsto\s*Sin estimación \(1 sin importe\)/)
    expect(tarjetas[1]).toHaveTextContent('Sin planes previstos')
    expect(tarjetas[4]).toHaveTextContent(/Equipos\s*0 \(parcial\)/)
    // Avisos: los vencidos no se arrastran y hay uno sin fecha
    expect(screen.getByRole('note')).toHaveTextContent(/3 planes vencidos/)
    expect(screen.getByRole('note')).toHaveTextContent(/1 sin fecha/)
    await u.click(tarjetas[0])
    expect(tarjetas[0]).toHaveAttribute('aria-expanded', 'true')
    const desglose = screen.getByRole('region', { name: 'Planes de Enero 2027' })
    expect(within(desglose).getByRole('link', { name: '9001-01-01' })).toHaveAttribute('href', '/planes/9001-01-01')
    expect(within(desglose).getByText('Programada')).toBeInTheDocument()
    // Sin tarifa fiable no se inventa un precio: el desglose lo dice en su resumen (la maqueta no lleva columna de importe).
    expect(desglose).toHaveTextContent('importe: Sin estimación (1 sin importe)')
    expect(desglose).not.toHaveTextContent('€')
    await u.click(within(desglose).getByRole('button', { name: 'Cerrar' }))
    expect(screen.queryByRole('region', { name: /Planes de/ })).toBeNull()
    expect(screen.getByLabelText('Año')).toHaveValue('2027')                 // se conserva el año y la vista
  })

  it('Trimestres: 4 tarjetas, T2 con el estimado de mayo; con teclado; los filtros se aplican también a la agenda', async () => {
    montar({ tablas: conPlanes } as never, '/vencimientos?vista=trimestres&anio=2027')
    const trimestres = await screen.findByRole('list', { name: 'Trimestres de 2027' })
    const t = within(trimestres).getAllByRole('button')
    expect(t.map((b) => b.textContent?.slice(0, 2))).toEqual(['T1', 'T2', 'T3', 'T4'])
    expect(t[2]).toHaveTextContent('Sin planes previstos')
    t[1].focus()
    const u = userEvent.setup()
    await u.keyboard('{Enter}')
    const desglose = screen.getByRole('region', { name: 'Planes de T2 2027' })
    expect(within(desglose).getByRole('link', { name: '9001-02-02' })).toBeInTheDocument()
    expect(within(desglose).getByText('Estimada (vencimiento)')).toBeInTheDocument()
    // Filtro de búsqueda compartido: los indicadores y la lista coinciden con lo filtrado
    await u.type(screen.getByRole('searchbox'), '9001-01-01')
    expect(within(screen.getByRole('list', { name: 'Trimestres de 2027' })).getAllByRole('button')[1]).toHaveTextContent('Sin planes previstos')
    expect(screen.getByRole('region', { name: 'Planes de T2 2027' })).toHaveTextContent('Sin planes previstos.')
    await u.click(screen.getByRole('button', { name: 'Quitar filtros' }))
    expect(screen.getByRole('list', { name: 'Trimestres de 2027' })).toBeInTheDocument()   // se conservan vista y año
  })
})

describe('#363 · Agenda Planes: vencido de noviembre con cita en enero, con filtros', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-12T10:00:00Z')) })
  afterEach(() => { vi.useRealTimers() })
  // 9001-03-01: vencido (01/11, días oficiales -31) y ya con cita el 20/01; fn_vencimientos lo da como PROGRAMADO.
  const vista = VISTA.map((x) => x.plan_id === '9001-03-01' ? { ...x, estado: 'PROGRAMADO', prioridad: null } : x)
  const t = { ...tablas, v_vencimientos: vista, planes: [{ id: '9001-03-01', fecha_programada: '2027-01-20', cantidad_prevista: 2 }] }
  const enero = async () => within(await screen.findByRole('list', { name: 'Meses de 2027' })).getAllByRole('button')[0]

  it('sale una vez en enero y sigue avisado como vencido; con búsqueda también; con otra zona, ni la visita ni el aviso', async () => {
    montar({ tablas: t } as never, '/vencimientos?vista=meses&anio=2027&buscar=9001-03-01')
    const e = await enero()
    expect(e).toHaveTextContent(/Centros\s*1/)
    expect(e).toHaveTextContent(/Equipos\s*2/)               // contado una vez (no 4)
    expect(screen.getByRole('note', { name: 'Vencidos con visita programada' })).toHaveTextContent('9001-03-01')
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await u.click(e)
    const desglose = screen.getByRole('region', { name: 'Planes de Enero 2027' })
    expect(within(desglose).getAllByRole('link', { name: '9001-03-01' })).toHaveLength(1)
    cleanup()
    montar({ tablas: t } as never, '/vencimientos?vista=meses&anio=2027&zona=48.02')
    expect(await enero()).toHaveTextContent('Sin planes previstos')
    expect(screen.queryByRole('note', { name: 'Vencidos con visita programada' })).toBeNull()
  })
})

describe('#345 · Agenda Planes: mover visitas y sugerencias por zona', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-12T10:00:00Z')) })
  afterEach(() => { vi.useRealTimers() })
  type Plan = { id: string; fecha_programada: string | null; cantidad_prevista: number | null }
  const conPlanes = (planes: Plan[], centros = CENTROS) => ({ ...tablas, centros, planes })
  const editarPlanes = (planes: Plan[]) => async (fn: string, a: Record<string, unknown>) => {
    if (fn === 'fn_dato_editar') Object.assign(planes.find((p) => p.id === a.p_registro)!, a.p_cambios as object)
    return { data: '1', error: null, status: 200 }
  }
  const editadas = (f: ReturnType<typeof clienteFalso>) =>
    f.rpc.mock.calls.filter(([n]) => n === 'fn_dato_editar').map(([, a]) => a as Record<string, unknown>)

  it('administración mueve la próxima visita: aviso en rojo si pasa del vencimiento, guarda la fecha programada y la agenda se actualiza', async () => {
    const planes: Plan[] = [{ id: '9001-01-01', fecha_programada: '2027-01-10', cantidad_prevista: 2 }, { id: '9001-02-02', fecha_programada: null, cantidad_prevista: 1 }]
    const f = montar({ tablas: conPlanes(planes), rpc: editarPlanes(planes) } as never, '/vencimientos?vista=meses&anio=2027&periodo=4')
    const desglose = await screen.findByRole('region', { name: 'Planes de Mayo 2027' })
    const u = userEvent.setup()
    await u.click(within(desglose).getByRole('button', { name: 'Mover 9001-02-02 a otro día' }))
    const grupo = within(desglose).getByRole('group', { name: 'Mover 9001-02-02' })
    const fecha = within(grupo).getByLabelText('Nueva fecha')
    await u.clear(fecha); await u.type(fecha, '2027-06-15')
    expect(within(grupo).getByRole('alert')).toHaveTextContent('Pasa del vencimiento (01/05/2027)')
    await u.click(within(grupo).getByRole('button', { name: 'Guardar' }))
    const meses = screen.getByRole('list', { name: 'Meses de 2027' })
    await waitFor(() => expect(within(meses).getAllByRole('button')[5]).toHaveTextContent(/Visitas\s*1/))
    expect(within(meses).getAllByRole('button')[4]).toHaveTextContent('Sin planes previstos')
    expect(editadas(f)).toEqual([{ p_clave: expect.any(String), p_tabla: 'planes', p_registro: '9001-02-02',
      p_cambios: { fecha_programada: '2027-06-15' }, p_antes: { fecha_programada: null } }])
  })

  it('las proyecciones no se mueven todavía y una fecha anterior a hoy no se puede guardar', async () => {
    const planes: Plan[] = [{ id: '9001-02-02', fecha_programada: null, cantidad_prevista: 1 }]
    montar({ tablas: conPlanes(planes), rpc: editarPlanes(planes) } as never, '/vencimientos?vista=meses&anio=2027&periodo=4')
    const desglose = await screen.findByRole('region', { name: 'Planes de Mayo 2027' })
    const u = userEvent.setup()
    await u.click(within(desglose).getByRole('button', { name: 'Mover 9001-02-02 a otro día' }))
    const grupo = within(desglose).getByRole('group', { name: 'Mover 9001-02-02' })
    await u.clear(within(grupo).getByLabelText('Nueva fecha')); await u.type(within(grupo).getByLabelText('Nueva fecha'), '2026-12-01')
    expect(within(grupo).getByText('No puede ser anterior a hoy.')).toBeInTheDocument()
    expect(within(grupo).getByRole('button', { name: 'Guardar' })).toBeDisabled()
  })

  it('sugerencia por zona: lleva la visita suelta al mes vecino de la misma zona y solo se mueve al pulsar «Mover»', async () => {
    const planes: Plan[] = [{ id: '9001-01-01', fecha_programada: '2027-04-20', cantidad_prevista: 2 }, { id: '9001-02-02', fecha_programada: null, cantidad_prevista: 1 }]
    const centros = CENTROS.map((c) => (c.id === 2 ? { ...c, zona_codigo: '48.01.02' } : c))
    const f = montar({ tablas: conPlanes(planes, centros), rpc: editarPlanes(planes) } as never, '/vencimientos?vista=meses&anio=2027')
    const u = userEvent.setup()
    await u.click(await screen.findByText(/Sugerencias para juntar salidas por zona \(1\)/))
    const sug = screen.getByRole('list', { name: 'Sugerencias por zona' })
    expect(sug).toHaveTextContent('mover 1 visita de mayo a abril (allí ya hay 1), el 20/04/2027. Planes: 9001-02-02.')
    expect(editadas(f)).toEqual([])
    await u.click(within(sug).getByRole('button', { name: 'Mover' }))
    await waitFor(() => expect(editadas(f)).toHaveLength(1))
    expect(editadas(f)[0]).toMatchObject({ p_registro: '9001-02-02', p_cambios: { fecha_programada: '2027-04-20' } })
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Meses de 2027' })).getAllByRole('button')[3]).toHaveTextContent(/Visitas\s*2/))
  })

  it('P1: guardado parcial de una sugerencia con dos visitas; se actualiza, lo dice y el reintento solo manda lo pendiente', async () => {
    const planes: Plan[] = [
      { id: '9001-01-01', fecha_programada: '2027-04-05', cantidad_prevista: 1 }, { id: '9001-01-02', fecha_programada: '2027-04-06', cantidad_prevista: 1 },
      { id: '9001-02-01', fecha_programada: '2027-04-07', cantidad_prevista: 1 }, { id: '9001-02-02', fecha_programada: null, cantidad_prevista: 1 },
      { id: '9001-03-01', fecha_programada: '2027-05-10', cantidad_prevista: 1 }, { id: '9001-03-02', fecha_programada: null, cantidad_prevista: 1 },
    ]
    const centros = CENTROS.map((c) => ({ ...c, zona_codigo: '48.01.02' }))
    let fallar = true
    const f = montar({ tablas: conPlanes(planes, centros), rpc: async (fn: string, a: Record<string, unknown>) => {
      if (fn === 'fn_dato_editar' && a.p_registro === '9001-03-01' && fallar) { fallar = false; return { data: null, error: { message: 'Error ficticio del servidor' }, status: 500 } }
      return editarPlanes(planes)(fn, a)
    } } as never, '/vencimientos?vista=meses&anio=2027')
    const u = userEvent.setup()
    await u.click(await screen.findByText(/Sugerencias para juntar salidas por zona \(1\)/))
    const sug = screen.getByRole('list', { name: 'Sugerencias por zona' })
    expect(sug).toHaveTextContent('mover 2 visitas de mayo a abril (allí ya hay 3), el 07/04/2027. Planes: 9001-02-02, 9001-03-01.')
    await u.click(within(sug).getByRole('button', { name: 'Mover' }))
    expect(await within(sug).findByText(/^Movidas: 9001-02-02\. Sin mover: 9001-03-01\. 9001-03-01: .* solo se reintenta lo pendiente\.$/)).toHaveAttribute('role', 'alert')
    // La agenda refleja lo ya movido: abril 4, mayo 1
    const meses = screen.getByRole('list', { name: 'Meses de 2027' })
    await waitFor(() => expect(within(meses).getAllByRole('button')[3]).toHaveTextContent(/Visitas\s*4/))
    await waitFor(() => expect(sug).toHaveTextContent('Planes: 9001-03-01.'))
    await u.click(within(sug).getByRole('button', { name: 'Mover' }))
    await waitFor(() => expect(within(meses).getAllByRole('button')[3]).toHaveTextContent(/Visitas\s*5/))
    expect(editadas(f).map((a) => a.p_registro)).toEqual(['9001-02-02', '9001-03-01', '9001-03-01'])
    expect(planes.find((p) => p.id === '9001-02-02')!.fecha_programada).toBe('2027-04-07')
  })

  it('oficina ve la agenda sin «Mover a…» ni sugerencias', async () => {
    const planes: Plan[] = [{ id: '9001-02-02', fecha_programada: null, cantidad_prevista: 1 }]
    montar({ tablas: conPlanes(planes), perfil: { nombre: 'Oficina ficticia', rol: 'oficina', activo: true } } as never, '/vencimientos?vista=meses&anio=2027&periodo=4')
    const desglose = await screen.findByRole('region', { name: 'Planes de Mayo 2027' })
    expect(within(desglose).queryByRole('button', { name: /Mover/ })).toBeNull()
    expect(screen.queryByText(/Sugerencias para juntar/)).toBeNull()
  })
})

describe('#344 · fila compacta y cifras que llevan a la Lista filtrada', () => {
  // Datos ficticios: días respecto a hoy ya calculados como los da v_vencimientos.
  const vista = [
    { ...VISTA[0], plan_id: '9001-21-01', centro_id: 1, dias: 0, estado: 'PRÓXIMO', prioridad: 'P2' },
    { ...VISTA[0], plan_id: '9001-21-02', centro_id: 1, dias: 7, estado: 'PRÓXIMO', prioridad: 'P2' },
    { ...VISTA[0], plan_id: '9001-21-03', centro_id: 2, dias: 8, estado: 'PRÓXIMO', prioridad: 'P3' },
    { ...VISTA[0], plan_id: '9001-21-04', centro_id: 2, dias: -1, estado: 'VENCIDO', prioridad: 'P1' },
    { ...VISTA[0], plan_id: '9001-21-05', centro_id: 3, dias: 3, estado: 'VENCIDO', prioridad: 'P1', reclama: true },
    { ...VISTA[0], plan_id: '9001-21-06', centro_id: 3, dias: 2, estado: 'PENDIENTE DE RESULTADO', prioridad: null },
  ]
  const tablasD = { ...tablas, v_vencimientos: vista }
  const cifra = (texto: string) => within(screen.getByRole('list', { name: 'Resumen de vencimientos' })).getByRole('link', { name: new RegExp(`^${texto}`) })

  it('«Vencen en 7 días»: de hoy a 7 inclusive y sin vencidos; desde Meses pasa a Lista, quita filtros previos y se puede quitar', async () => {
    montar({ tablas: tablasD } as never, '/vencimientos?vista=meses&anio=2027&buscar=9001-21-03&en_marcha=ocultar&zona=48.02')
    await screen.findByRole('list', { name: 'Resumen de vencimientos' })
    expect(cifra('Vencen en 7 días')).toHaveTextContent(/Vencen en 7 días\s*3/)
    const u = userEvent.setup()
    await u.click(cifra('Vencen en 7 días'))
    expect(screen.getByRole('button', { name: 'Lista' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByLabelText('Año')).toBeNull()
    expect(planesEnPantalla()).toEqual(expect.arrayContaining(['9001-21-01', '9001-21-02', '9001-21-06']))
    expect(planesEnPantalla()).toHaveLength(3)
    expect(screen.getByRole('searchbox')).toHaveValue('')
    expect(cifra('Vencen en 7 días')).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('status')).toHaveTextContent('Solo los que vencen de hoy a 7 días (sin los vencidos).')
    await u.click(screen.getByRole('button', { name: 'Quitar este filtro' }))
    expect(planesEnPantalla()).toHaveLength(6)
    expect(cifra('Vencen en 7 días')).not.toHaveAttribute('aria-current')
  })

  it('Vencidos, P1 y Reclaman: cada una enseña los planes que cuenta; con teclado', async () => {
    montar({ tablas: tablasD } as never, '/vencimientos?vista=trimestres&prioridad=P3')
    await screen.findByRole('list', { name: 'Resumen de vencimientos' })
    const u = userEvent.setup()
    for (const [texto, n, planes] of [
      ['Vencidos', 2, ['9001-21-04', '9001-21-05']],
      ['Prioridad P1', 2, ['9001-21-04', '9001-21-05']],
      ['Reclaman', 1, ['9001-21-05']],
    ] as const) {
      expect(cifra(texto)).toHaveTextContent(new RegExp(`${texto}\\s*${n}`))
      cifra(texto).focus()
      await u.keyboard('{Enter}')
      expect(screen.getByRole('button', { name: 'Lista' })).toHaveAttribute('aria-pressed', 'true')
      expect([...planesEnPantalla()].sort()).toEqual([...planes])
      expect(cifra(texto)).toHaveAttribute('aria-current', 'true')
    }
    // Reclaman deja marcada la casilla, que sigue filtrando igual
    const casilla = screen.getByRole('checkbox', { name: 'Solo los que reclaman' })
    expect(casilla).toBeChecked()
    await u.click(casilla)
    expect(planesEnPantalla()).toHaveLength(6)
  })

  it('fila compacta: año (solo en Meses y Trimestres) y las dos casillas juntas; la vista, en la cabecera (maqueta del 20/12)', async () => {
    montar({ tablas: tablasD } as never, '/vencimientos?vista=meses')
    await screen.findByRole('list', { name: 'Resumen de vencimientos' })
    expect(screen.getByRole('group', { name: 'Vista' }).closest('.agenda-cabecera')).not.toBeNull()
    const fila = document.querySelector('.fila-vista') as HTMLElement
    expect(within(fila).getByLabelText('Año')).toBeInTheDocument()
    expect(within(fila).getByRole('checkbox', { name: 'Solo los que reclaman' })).toBeInTheDocument()
    const u = userEvent.setup()
    await u.click(within(fila).getByRole('checkbox', { name: 'Solo los que reclaman' }))
    expect(screen.getByText(/1 de 6 planes en la agenda/)).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Lista' }))
    expect(within(fila).queryByLabelText('Año')).toBeNull()
    expect(within(fila).getByRole('checkbox', { name: 'Solo los que reclaman' })).toBeChecked()
    expect(planesEnPantalla()).toEqual(['9001-21-05'])
  })
})

describe('#355 · selectores de plazo y prioridad en las tarjetas (PC)', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { vi.unstubAllGlobals() })
  // Límites de días y prioridades ficticios (días ya calculados como los da v_vencimientos)
  const d = (n: number, dias: number, prioridad: string | null, estado = 'PRÓXIMO') =>
    ({ ...VISTA[0], plan_id: `9001-31-${String(n).padStart(2, '0')}`, centro_id: 1, dias, prioridad, estado })
  const vista = [
    d(1, 0, 'P1'), d(2, 7, 'P2'), d(3, 8, 'P3'), d(4, 14, 'P4'), d(5, 15, null), d(6, 30, 'P2'), d(7, 31, 'P1'),
    d(8, -1, 'P1', 'VENCIDO'), d(9, 5, 'P3', 'VENCIDO'),
  ]
  const tablasD = { ...tablas, v_vencimientos: vista }
  const cifra = (re: RegExp) => within(screen.getByRole('list', { name: 'Resumen de vencimientos' })).getByRole('link', { name: re })
  const valor = (el: HTMLElement) => Number(el.querySelector('.cifra-valor')!.textContent)

  it.each([
    ['1 semana', 7, ['01', '02']], ['2 semanas', 14, ['01', '02', '03', '04']], ['1 mes (30 días)', 30, ['01', '02', '03', '04', '05', '06']],
  ] as const)('plazo «%s»: de hoy a %i días inclusive, sin vencidos; recalcula sin navegar y la Lista enseña lo mismo', async (opcion, dias, planes) => {
    montar({ tablas: tablasD } as never, '/vencimientos?vista=meses&anio=2027')
    await screen.findByRole('list', { name: 'Resumen de vencimientos' })
    const u = userEvent.setup()
    await u.selectOptions(screen.getByLabelText('Plazo de «Vencen en»'), opcion)
    const tarjeta = cifra(/^Vencen en/)
    expect(tarjeta).toHaveTextContent(`Vencen en ${dias} días`)
    expect(valor(tarjeta)).toBe(planes.length)
    expect(screen.getByRole('button', { name: 'Meses' })).toHaveAttribute('aria-pressed', 'true')   // no ha navegado
    await u.click(tarjeta)
    expect(screen.getByRole('button', { name: 'Lista' })).toHaveAttribute('aria-pressed', 'true')
    expect([...planesEnPantalla()].sort()).toEqual(planes.map((n) => `9001-31-${n}`))
    expect(cifra(/^Vencen en/)).toHaveAttribute('aria-current', 'true')
    expect(screen.getByLabelText('Plazo de «Vencen en»')).toHaveValue(String(dias))              // se conserva
  })

  it.each([
    ['P1', 1, ['01', '07', '08']], ['P1 + P2', 2, ['01', '02', '06', '07', '08']], ['P1 + P2 + P3', 3, ['01', '02', '03', '06', '07', '08', '09']],
  ] as const)('prioridad «%s»: acumulada, sin P4 ni sin prioridad; la Lista enseña lo mismo (con teclado)', async (opcion, _n, planes) => {
    montar({ tablas: tablasD } as never)
    await screen.findByRole('list', { name: 'Resumen de vencimientos' })
    const u = userEvent.setup()
    await u.selectOptions(screen.getByLabelText('Prioridades que cuenta'), opcion)
    const tarjeta = cifra(/^Prioridad/)
    expect(tarjeta).toHaveTextContent(`Prioridad ${opcion}`)
    expect(valor(tarjeta)).toBe(planes.length)
    tarjeta.focus()
    await u.keyboard('{Enter}')
    expect([...planesEnPantalla()].sort()).toEqual(planes.map((n) => `9001-31-${n}`))
    expect(cifra(/^Prioridad/)).toHaveAttribute('aria-current', 'true')
  })

  it('el selector no está dentro del enlace; con Tab se llega del enlace a su selector; Vencidos y Reclaman siguen igual', async () => {
    montar({ tablas: tablasD } as never)
    await screen.findByRole('list', { name: 'Resumen de vencimientos' })
    const plazo = screen.getByLabelText('Plazo de «Vencen en»')
    expect(plazo.closest('a')).toBeNull()
    cifra(/^Vencen en/).focus()
    const u = userEvent.setup()
    await u.tab()
    expect(document.activeElement).toBe(plazo)
    expect(cifra(/^Vencidos/)).toHaveAttribute('href', '/vencimientos?estado=VENCIDO')
    expect(valor(cifra(/^Vencidos/))).toBe(2)
    expect(cifra(/^Reclaman/)).toHaveAttribute('href', '/vencimientos?reclama=1')
    expect(screen.getAllByRole('combobox', { name: /Plazo|Prioridades que cuenta/ })).toHaveLength(2)
  })

  // P1 de revisión sobre 3d6ce77: Atrás/Adelante vuelven a poner selector, cifra y Lista según la dirección recuperada.
  function montarConHistorial(ruta: string) {
    let ir: ((n: number) => void) | null = null
    function Historial() { const navegar = useNavigate(); ir = (n) => navegar(n); return null }
    const f = clienteFalso({ sesionInicial: true, tablas: tablasD } as never)
    render(<MemoryRouter initialEntries={[ruta]}><Historial /><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
    return (n: number) => act(() => ir!(n))
  }
  const lista = () => [...planesEnPantalla()].sort()
  const P = (...n: string[]) => n.map((x) => `9001-31-${x}`)

  it('plazo: ?dias=7 → elegir 30 (sin navegar) → pulsar la tarjeta → Atrás vuelve a 7 → Adelante a 30; y a la dirección sin parámetro', async () => {
    const ir = montarConHistorial('/vencimientos')
    await screen.findByRole('list', { name: 'Resumen de vencimientos' })
    const u = userEvent.setup()
    await u.click(cifra(/^Vencen en/))                                      // /vencimientos?dias=7
    expect(lista()).toEqual(P('01', '02'))
    await u.selectOptions(screen.getByLabelText('Plazo de «Vencen en»'), '1 mes (30 días)')
    expect(cifra(/^Vencen en/)).toHaveTextContent(/Vencen en 30 días\s*6/)
    expect(lista()).toEqual(P('01', '02'))                                  // no ha navegado: la Lista sigue en 7
    await u.type(screen.getByRole('searchbox'), '9001')                    // otro filtro: se conserva el ajuste local
    expect(screen.getByLabelText('Plazo de «Vencen en»')).toHaveValue('30')
    await u.clear(screen.getByRole('searchbox'))
    await u.click(cifra(/^Vencen en/))                                      // /vencimientos?dias=30
    expect(lista()).toEqual(P('01', '02', '03', '04', '05', '06'))
    ir(-1)                                                                  // Atrás: ?dias=7
    expect(screen.getByLabelText('Plazo de «Vencen en»')).toHaveValue('7')
    expect(cifra(/^Vencen en/)).toHaveTextContent(/Vencen en 7 días\s*2/)
    expect(cifra(/^Vencen en/)).toHaveAttribute('aria-current', 'true')
    expect(lista()).toEqual(P('01', '02'))
    ir(1)                                                                   // Adelante: ?dias=30
    expect(screen.getByLabelText('Plazo de «Vencen en»')).toHaveValue('30')
    expect(cifra(/^Vencen en/)).toHaveTextContent(/Vencen en 30 días\s*6/)
    expect(lista()).toEqual(P('01', '02', '03', '04', '05', '06'))
    ir(-1); ir(-1)                                                          // hasta la dirección sin parámetro
    expect(screen.getByLabelText('Plazo de «Vencen en»')).toHaveValue('7')
    expect(cifra(/^Vencen en/)).toHaveTextContent(/Vencen en 7 días\s*2/)
    expect(cifra(/^Vencen en/)).not.toHaveAttribute('aria-current')
    expect(lista()).toHaveLength(9)                                         // sin filtro: todos
  })

  it('prioridad acumulada: elegir P1 + P2 y pulsar → Atrás a la dirección sin parámetro (P1) → Adelante (P1 + P2)', async () => {
    const ir = montarConHistorial('/vencimientos')
    await screen.findByRole('list', { name: 'Resumen de vencimientos' })
    const u = userEvent.setup()
    await u.selectOptions(screen.getByLabelText('Prioridades que cuenta'), 'P1 + P2')
    expect(lista()).toHaveLength(9)                                         // sin navegar
    await u.click(cifra(/^Prioridad/))                                      // ?prioridad=P1,P2
    expect(lista()).toEqual(P('01', '02', '06', '07', '08'))
    await u.selectOptions(screen.getByLabelText('Prioridades que cuenta'), 'P1 + P2 + P3')
    await u.click(cifra(/^Prioridad/))                                      // ?prioridad=P1,P2,P3
    expect(lista()).toEqual(P('01', '02', '03', '06', '07', '08', '09'))
    ir(-1)                                                                  // Atrás: P1,P2
    expect(screen.getByLabelText('Prioridades que cuenta')).toHaveValue('2')
    expect(cifra(/^Prioridad/)).toHaveTextContent(/Prioridad P1 \+ P2\s*5/)
    expect(lista()).toEqual(P('01', '02', '06', '07', '08'))
    ir(-1)                                                                  // Atrás: sin parámetro
    expect(screen.getByLabelText('Prioridades que cuenta')).toHaveValue('1')
    expect(cifra(/^Prioridad/)).toHaveTextContent(/Prioridad P1\s*3/)
    expect(lista()).toHaveLength(9)
    ir(1)                                                                   // Adelante: P1,P2
    expect(screen.getByLabelText('Prioridades que cuenta')).toHaveValue('2')
    expect(cifra(/^Prioridad/)).toHaveTextContent(/Prioridad P1 \+ P2\s*5/)
    expect(cifra(/^Prioridad/)).toHaveAttribute('aria-current', 'true')
    expect(lista()).toEqual(P('01', '02', '06', '07', '08'))
  })

  it('en el móvil no hay selectores: 7 días y P1, como antes', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }))
    montar({ tablas: tablasD } as never)
    await screen.findByRole('list', { name: 'Resumen de vencimientos' })
    expect(screen.queryByLabelText('Plazo de «Vencen en»')).toBeNull()
    expect(screen.queryByLabelText('Prioridades que cuenta')).toBeNull()
    expect(cifra(/^Vencen en/)).toHaveTextContent(/Vencen en 7 días\s*2/)
    expect(cifra(/^Prioridad/)).toHaveTextContent(/Prioridad P1\s*3/)
  })
})

describe('#403 · Agenda Planes: filas sin plan', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-12T10:00:00Z')) })
  afterEach(() => { vi.useRealTimers() })
  const planes = [{ id: '9001-02-02', fecha_programada: null, cantidad_prevista: null }]

  it('si llega una fila sin plan, la agenda lo dice y no la mete en ningún mes; sin ellas, no dice nada', async () => {
    // Red: la vista de vencimientos da una fila por plan. Una sin código no es una cita ni un atraso.
    const sinPlan = { ...VISTA[3], plan_id: null as unknown as string, vencimiento: '2027-05-10' }
    montar({ tablas: { ...tablas, v_vencimientos: [...VISTA, sinPlan], planes } } as never, '/vencimientos?vista=meses&anio=2027')
    expect(await screen.findByText(/1 fila sin plan de mantenimiento no entra\s+en\s+la previsión\./)).toBeInTheDocument()
    const meses = screen.getByRole('list', { name: 'Meses de 2027' })
    expect(meses).not.toHaveTextContent(/null|undefined/)
  })

  it('con todos los planes con su código (lo de hoy), el aviso no aparece', async () => {
    montar({ tablas: { ...tablas, planes } } as never, '/vencimientos?vista=meses&anio=2027')
    await screen.findByRole('list', { name: 'Meses de 2027' })
    expect(screen.queryByText(/sin plan de mantenimiento no entra/)).toBeNull()
  })
})

describe('Agenda Planes · maqueta del 20/12 (PC)', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-12T10:00:00Z')) })
  afterEach(() => { vi.useRealTimers() })
  const conPlanes = { ...tablas, planes: [
    { id: '9001-01-01', fecha_programada: '2027-01-10', cantidad_prevista: 2 },
    { id: '9001-02-02', fecha_programada: '2027-05-20', cantidad_prevista: 3 },   // programada después del vencimiento (01/05/2027)
  ] }

  it('cabecera «Planificar · Agenda Planes» con la vista a la derecha; meses abreviados con su cifra, que abre sus planes', async () => {
    montar({ tablas: conPlanes } as never, '/vencimientos?vista=meses&anio=2027')
    expect(await screen.findByRole('heading', { level: 1, name: 'Planes SAT' })).toBeInTheDocument()
    expect(document.querySelector('.agenda-cabecera .seccion-etiqueta')).toHaveTextContent('Planificar')
    const meses = await screen.findByRole('list', { name: 'Meses de 2027' })
    const tarjetas = within(meses).getAllByRole('button')
    expect(tarjetas[0].querySelector('.agenda-cifra')).toHaveTextContent('1')
    expect(tarjetas[0].querySelector('.agenda-periodo [aria-hidden="true"]')).toHaveTextContent(/^Ene$/)
    expect(tarjetas[1].querySelector('.agenda-cifra')).toHaveTextContent('0')
    expect(screen.getByText(/en 2027 · 6 planes en la agenda/)).toBeInTheDocument()
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await u.click(tarjetas[4])
    const desglose = screen.getByRole('region', { name: 'Planes de Mayo 2027' })
    expect(within(desglose).getByRole('heading', { level: 2 })).toHaveTextContent('Mayo de 2027 · 1 visita')
    // Pasa del vencimiento: el vencimiento y la fecha, en rojo y con texto (no solo color).
    expect(within(desglose).getByText('20/05/2027 · pasa del vencimiento')).toHaveClass('agenda-tarde')
    expect(within(desglose).getByRole('link', { name: '9001-02-02' })).toHaveAttribute('href', '/planes/9001-02-02')
    expect(screen.getByText(/Nada se mueve solo/)).toBeInTheDocument()   // administración: aviso del pie
  })

  it('con una sola zona en el filtro, la cuenta y el desglose lo dicen («… de la zona 48.01 …»)', async () => {
    montar({ tablas: conPlanes } as never, '/vencimientos?vista=meses&anio=2027&zona=48.01&periodo=0')
    expect(await screen.findByText(/de la zona 48\.01 · Zona ficticia uno en 2027/)).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Planes de Enero 2027' })).toHaveTextContent('Enero de 2027 · zona 48.01 · Zona ficticia uno · 1 visita')
  })

  it('la sugerencia se ve a la vista (sin desplegar) y «Descartar» la quita sin mover nada', async () => {
    const planes = [{ id: '9001-01-01', fecha_programada: '2027-04-20', cantidad_prevista: 2 }, { id: '9001-02-02', fecha_programada: null, cantidad_prevista: 1 }]
    const centros = CENTROS.map((c) => (c.id === 2 ? { ...c, zona_codigo: '48.01.02' } : c))
    const f = montar({ tablas: { ...tablas, centros, planes } } as never, '/vencimientos?vista=meses&anio=2027')
    const sug = await screen.findByRole('list', { name: 'Sugerencias por zona' })
    expect(within(sug).getByRole('button', { name: 'Mover' })).toBeVisible()
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await u.click(within(sug).getByRole('button', { name: 'Descartar' }))
    expect(screen.queryByRole('list', { name: 'Sugerencias por zona' })).toBeNull()
    expect(f.rpc.mock.calls.filter(([n]) => n === 'fn_dato_editar')).toEqual([])
  })

  it('si no se pueden leer los trabajos en marcha, la lista sale y se dice', async () => {
    montar({ sinColumna: { tabla: 'trabajos', columna: 'plan_id' } } as never)
    expect(await screen.findByText('6 planes')).toBeInTheDocument()
    expect(await screen.findByText(/No se ha podido saber qué planes tienen un trabajo en marcha/)).toHaveAttribute('role', 'status')
  })

  it('trabajos en marcha: se leen todos (más de 1000) y uno sin plan no cuenta como plan en marcha', async () => {
    const trabajos = [
      ...Array.from({ length: 1200 }, (_, i) => ({ id: i + 1, plan_id: null, tipo: 'INC', donde_se_hace: 'CENTRO', estado: 'ABIERTO' })),
      { id: 5000, plan_id: '9001-02-01', tipo: 'MANTENIMIENTO', donde_se_hace: 'TALLER', estado: 'ABIERTO' },
    ]
    montar({ tablas: { ...tablas, trabajos } } as never)
    expect(await screen.findByRole('checkbox', { name: 'Ocultar los que tienen trabajo en marcha (1)' })).toBeInTheDocument()
    const fila = screen.getAllByRole('row').find((r) => r.textContent?.includes('9001-02-01'))!
    expect(within(fila).getByText('Trabajo en marcha')).toBeInTheDocument()
  })
})

describe('Vencimientos · ciclo anclado (21/12/2026)', () => {
  const ciclo = (plan: string, x: Record<string, unknown> = {}) => ({ plan_id: plan, fecha_visita: null, margen_dias: 90, ciclo_por_decidir: false,
    servicio_por_decidir: null, fecha_por_decidir: null, ciclo_base: null, ciclo_numero: 1, ...x })
  it('un vencido con visita sale «VENCIDO · visita dd/mm» y el ciclo por decidir se ve', async () => {
    montar({ tablas: { ...tablas, v_vencimientos_ciclo: [
      ciclo('9001-01-02', { fecha_visita: '2027-01-20' }), ciclo('9001-03-02', { ciclo_por_decidir: true, servicio_por_decidir: 5 }),
    ] } })
    expect(await screen.findByText('VENCIDO · visita 20/01')).toBeInTheDocument()
    expect(screen.getByText('VENCIDO · ciclo por decidir')).toBeInTheDocument()
    expect(screen.queryByText(/aún no tiene el ciclo anclado/)).toBeNull()
  })
  it('sin el ciclo en la base: la lista sale como antes y lo avisa (AUD-06)', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas })
    const from = f.cliente.from.bind(f.cliente)
    ;(f.cliente as unknown as { from: (t: string) => unknown }).from = (t: string) => t === 'v_vencimientos_ciclo'
      ? consultaFalsa([], { code: 'PGRST205', message: 'Could not find the table public.v_vencimientos_ciclo' }) : from(t)
    render(<MemoryRouter initialEntries={['/vencimientos']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
    expect(await screen.findByText('6 planes')).toBeInTheDocument()
    expect(screen.getByText(/aún no tiene el ciclo anclado/)).toBeInTheDocument()
  })
})
