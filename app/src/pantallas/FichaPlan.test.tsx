// Ficha del plan (#25) con datos ficticios.
import { describe, expect, it } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasFicha } from '../pruebas/fichaFicticia'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function montar(opciones: Parameters<typeof clienteFalso>[0] = {}, ruta = '/planes/9001-01-01') {
  const f = clienteFalso({ sesionInicial: true, tablas: tablasFicha(), ...opciones })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}

/** La línea de un trabajo en «Trabajos», por su código. */
const linea = (codigo: string) => screen.findByRole('listitem', { name: `Trabajo ${codigo}` })
/** Lo que toca hacer con un trabajo abierto, en la cabecera. */
const ahora = (codigo: string) => screen.findByRole('group', { name: `Siguiente paso de ${codigo}` })

describe('Ficha del plan', () => {
  it.each(['administracion', 'oficina', 'tecnico'] as const)('acciones de historial para %s', async (rol) => {
    montar({ perfil: { nombre: 'Persona ficticia', rol, activo: true } })
    if (rol === 'tecnico') await screen.findByRole('heading', { name: 'Solo para la oficina' })
    else await screen.findByRole('heading', { name: 'Historial de servicios' })

    const editar = screen.queryByRole('link', { name: 'Editar plan' })
    const rectificar = screen.queryByRole('button', { name: 'Rectificar servicio' })
    const registrar = screen.queryByRole('button', { name: 'Registrar servicio anterior' })
    if (rol === 'administracion') {
      expect(editar).toHaveAttribute('href', '/datos/planes/9001-01-01')
      expect(rectificar).toBeInTheDocument()
      expect(registrar).toBeInTheDocument()
    } else {
      expect(editar).toBeNull()
      expect(rectificar).toBeNull()
      expect(registrar).toBeNull()
    }
  })

  it('Tipo de SAT (#325): su nombre comercial, «Sin definir» si no tiene y nada si la base aún no lo tiene', async () => {
    const t = tablasFicha(); (t.planes[0] as Record<string, unknown>).modalidad_sat = 'RUTA_TALLER'
    montar({ tablas: t })
    expect((await screen.findByText('Tipo de SAT')).nextElementSibling).toHaveTextContent('SAT Ruta Taller')
    cleanup()
    const t2 = tablasFicha(); (t2.planes[0] as Record<string, unknown>).modalidad_sat = null
    montar({ tablas: t2 })
    expect((await screen.findByText('Tipo de SAT')).nextElementSibling).toHaveTextContent('Sin definir')
    cleanup()
    montar()
    await screen.findByText('AL DÍA · vence 01/03/2027')
    expect(screen.queryByText(/Tipo de SAT/)).toBeNull()
  })

  it('vencimiento y situación física a la vez', async () => {
    montar()
    expect(await screen.findByText('AL DÍA · vence 01/03/2027')).toBeInTheDocument()
    expect(screen.getByText('2 equipos en taller, pendientes de entrega')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: '9001-01-01' })).toBeInTheDocument()
    expect(screen.getByText('Cliente ficticio 9001')).toBeInTheDocument()
  })

  it('administración registra el trabajo de campo desde la ficha (solo en los trabajos abiertos); la oficina no', async () => {
    montar()
    const abierto = await linea('T-00011')
    expect(within(abierto).getByRole('link', { name: /T-00011/ })).toHaveAttribute('href', '/trabajos/11')
    expect(within(abierto).getByRole('link', { name: 'Recogida e identificación' })).toHaveAttribute('href', '/trabajos/11/recogida')
    expect(within(abierto).getByRole('link', { name: 'Taller' })).toHaveAttribute('href', '/taller')
    expect(within(abierto).getByRole('link', { name: 'Entrega y resultado' })).toHaveAttribute('href', '/trabajos/11/entrega')
    // Cerrado: solo el enlace a su ficha.
    expect(within(await linea('T-00003')).getAllByRole('link')).toHaveLength(1)
    cleanup()
    montar({ perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true },
      rpc: async () => ({ data: true, error: null, status: 200 }) })
    const abiertoOficina = await linea('T-00011')
    // #238: la oficina sí recibe e identifica equipos (solo en trabajos abiertos).
    expect(await within(abiertoOficina).findByRole('link', { name: 'Recogida e identificación' })).toHaveAttribute('href', '/trabajos/11/recogida')
    expect(screen.queryByRole('link', { name: 'Entrega y resultado' })).toBeNull()
    // 23/12: con los equipos ya terminados en el taller no se ofrece darles entrada.
    expect(screen.queryByRole('link', { name: /Dar entrada/ })).toBeNull()
    expect(within(await linea('T-00003')).getAllByRole('link')).toHaveLength(1)
  })

  it('antes de la migración la oficina no tiene enlace de recepción', async () => {
    montar({ perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true },
      rpc: async () => ({ data: null, error: { code: 'PGRST202' }, status: 404 }) })
    expect(within(await linea('T-00011')).queryByRole('link', { name: 'Recogida e identificación' })).toBeNull()
  })

  it('historial de servicios (con anulados marcados) y de eventos del plan y sus trabajos', async () => {
    montar()
    await screen.findByText('AL DÍA · vence 01/03/2027')
    const servicios = screen.getByRole('list', { name: 'Servicios del plan' })
    expect(within(servicios).getAllByRole('listitem')).toHaveLength(2)
    expect(within(servicios).getByText('Anulado')).toBeInTheDocument()
    const eventos = screen.getByRole('region', { name: 'Cronología' })
    const textos = within(eventos).getAllByRole('listitem').map((li) => li.textContent)
    // Los de otro plan no salen, aunque su registro_id coincida con un trabajo de este plan.
    expect(textos).toHaveLength(4)
    expect(textos[0]).toMatch(/Rectificación/)                    // más reciente primero
    expect(textos[1]).toMatch(/Equipo terminado\s*móvil/)
    expect(textos[3]).toMatch(/Entrega\s*móvil/)
    expect(within(eventos).getAllByRole('heading', { level: 3 }).at(-1)).toHaveTextContent('Domingo, 1 de marzo de 2026')
  })

  it('aviso de conflicto con las dos actuaciones; decidir exige explicación y llama a fn_conflicto_resolver', async () => {
    const tablas = tablasFicha()
    const f = montar({
      tablas,
      rpc: async () => { tablas.v_conflictos_abiertos.splice(0); return { data: null, error: null, status: 200 } },
    })
    const aviso = await screen.findByRole('region', { name: 'Conflictos abiertos' })
    expect(within(aviso).getByText('Hay 1 conflicto por decidir')).toBeInTheDocument()
    expect(aviso).toHaveTextContent('terminar un equipo')
    expect(aviso).toHaveTextContent('Equipo duplicado')
    const aplicar = within(aviso).getByRole('button', { name: 'Aplicar la anotación' })
    expect(aplicar).toBeDisabled()

    const u = userEvent.setup()
    await u.type(within(aviso).getByLabelText('Explicación (obligatoria)'), 'Era otro equipo')
    await u.click(aplicar)
    expect(f.rpc).toHaveBeenCalledWith('fn_conflicto_resolver', expect.objectContaining({
      p_conflicto_id: 7, p_decision: 'APLICAR', p_resolucion: 'Era otro equipo',
    }))
    expect(await screen.findByText('AL DÍA · vence 01/03/2027')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Conflictos abiertos' })).not.toBeInTheDocument()
  })

  it('si el servidor rechaza la decisión, no se aplicó nada: se puede decidir otra cosa con clave nueva', async () => {
    const llamadas: Record<string, unknown>[] = []
    montar({ rpc: async (fn, a) => { if (fn === 'fn_tecnico_para_plan') return { data: null, error: { code: 'PGRST202', message: 'sin #306' }, status: 404 }; llamadas.push(a); return { data: null, error: { message: 'El conflicto ya está resuelto' }, status: 400 } } })
    const aviso = await screen.findByRole('region', { name: 'Conflictos abiertos' })
    const u = userEvent.setup()
    await u.type(within(aviso).getByLabelText('Explicación (obligatoria)'), 'No procede')
    await u.click(within(aviso).getByRole('button', { name: 'Descartarla' }))
    expect(await within(aviso).findByRole('alert')).toHaveTextContent('El conflicto ya está resuelto')
    await u.click(within(aviso).getByRole('button', { name: 'Aplicar la anotación' }))
    expect(llamadas.map((a) => a.p_decision)).toEqual(['DESCARTAR', 'APLICAR'])
    expect(llamadas[0].p_clave).not.toBe(llamadas[1].p_clave)
  })

  it('si se pierde la respuesta, solo se puede repetir la MISMA decisión con la misma clave y explicación', async () => {
    const tablas = tablasFicha()
    const llamadas: Record<string, unknown>[] = []
    const f = montar({
      tablas,
      rpc: async (fn, a) => {
        if (fn === 'fn_tecnico_para_plan') return { data: null, error: { code: 'PGRST202', message: 'sin #306' }, status: 404 }   // ayuda de #306, aparte
        llamadas.push(a)
        if (llamadas.length === 1) return { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
        tablas.v_conflictos_abiertos.splice(0)       // el servidor ya lo había aplicado: devuelve lo mismo
        return { data: { estado: 'RESUELTO' }, error: null, status: 200 }
      },
    })
    const aviso = await screen.findByRole('region', { name: 'Conflictos abiertos' })
    const u = userEvent.setup()
    await u.type(within(aviso).getByLabelText('Explicación (obligatoria)'), 'Era otro equipo')
    await u.click(within(aviso).getByRole('button', { name: 'Aplicar la anotación' }))
    expect(await within(aviso).findByRole('alert')).toHaveTextContent('No se sabe si se guardó')
    expect(within(aviso).getByRole('button', { name: 'Descartarla' })).toBeDisabled()
    expect(within(aviso).getByLabelText('Explicación (obligatoria)')).toBeDisabled()
    await u.click(within(aviso).getByRole('button', { name: 'Aplicar la anotación' }))
    expect(llamadas).toHaveLength(2)
    expect(llamadas[1]).toEqual(llamadas[0])                  // misma clave, decisión y explicación
    expect(await screen.findByText('AL DÍA · vence 01/03/2027')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Conflictos abiertos' })).not.toBeInTheDocument()
    expect(f.rpc.mock.calls.filter((c) => c[0] !== 'fn_tecnico_para_plan')).toHaveLength(2)   // sin la ayuda de #306
  })

  it('sin conflictos no hay aviso', async () => {
    const tablas = tablasFicha()
    tablas.v_conflictos_abiertos = []
    montar({ tablas })
    await screen.findByText('AL DÍA · vence 01/03/2027')
    expect(screen.queryByRole('region', { name: 'Conflictos abiertos' })).not.toBeInTheDocument()
  })

  it('plan inexistente o sin permiso', async () => {
    montar({}, '/planes/9001-09-09')
    expect(await screen.findByText('No existe o no tienes permiso para verlo.')).toBeInTheDocument()
  })

  it('desde vencimientos se llega a la ficha', async () => {
    const tablas = {
      ...tablasFicha(),
      v_vencimientos: [{ ...tablasFicha().v_vencimientos[0], centro_id: 1, situacion: 'ACTIVO', reclama: false }],
      centros: [{ id: 1, nombre: 'Centro ficticio 01', poblacion: 'Municipio ficticio', zona_codigo: null, clientes: { nombre: 'Cliente ficticio 9001' } }],
      zonas: [],
    }
    montar({ tablas }, '/vencimientos')
    await userEvent.setup().click(await screen.findByRole('link', { name: '9001-01-01' }))
    expect(await screen.findByText('2 equipos en taller, pendientes de entrega')).toBeInTheDocument()
  })

  it('el técnico no ve la ficha', async () => {
    montar({ perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true } })
    expect(await screen.findByRole('heading', { name: 'Solo para la oficina' })).toBeInTheDocument()
  })

  describe('qué toca ahora, según dónde están los equipos (23/12: la misma lógica que la lista de Trabajos)', () => {
    const con = (situacion: string, paradas: Record<string, unknown>[] = []) => {
      const t = tablasFicha()
      t.trabajo_equipos = [{ id: 21, trabajo_id: 11, equipo_id: null, cantidad: 2, situacion, anulado: false }]
      t.v_trabajos_progreso = t.v_trabajos_progreso.map((x) => ({ ...x, terminados: 0, pendientes: 2, pendientes_entrega: 0, se_puede_cerrar: false, motivo_no_cerrable: 'Falta registrar el resultado REALIZADO' }))
      t.trabajos = t.trabajos.map((x) => ({ ...x, abierto_en: '2026-12-18T10:00:00Z' }))
      return { ...t, paradas } as unknown as Record<string, unknown[]>
    }
    const parada = { id: 1, plan_id: '9001-01-01', trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'PENDIENTE', salidas: { id: 5, fecha: '2027-01-08', estado: 'PREPARADA' } }

    it.each(['oficina', 'administracion'] as const)('%s: nadie los ha recogido, no se ofrece darles entrada; se programa la recogida', async (rol) => {
      montar({ tablas: con('EN_CLIENTE'), perfil: { nombre: 'Persona ficticia', rol, activo: true }, rpc: async () => ({ data: true, error: null, status: 200 }) })
      const g = await ahora('T-00011')
      expect(await within(g).findByRole('link', { name: 'Programar recogida' })).toHaveAttribute('href', '/salidas/nueva?planes=9001-01-01')
      expect(within(g).getByRole('link', { name: 'Han llegado al taller' })).toHaveAttribute('href', '/trabajos/11/recogida')
      expect(screen.queryByRole('link', { name: /Dar entrada/ })).toBeNull()
    })
    it('con la recogida ya en una salida, lleva a esa salida', async () => {
      montar({ tablas: con('EN_CLIENTE', [parada]) })
      expect(await within(await ahora('T-00011')).findByRole('link', { name: 'Ver la salida del 08/01' })).toHaveAttribute('href', '/salidas/5')
    })
    it('recogidos y de camino: ahí sí, dar entrada al taller', async () => {
      montar({ tablas: con('RECOGIDO') })
      expect(within(await ahora('T-00011')).getByRole('link', { name: 'Dar entrada al taller (2)' })).toHaveAttribute('href', '/trabajos/11/recogida')
      expect(screen.queryByRole('link', { name: 'Programar recogida' })).toBeNull()
    })
    it('sin la fecha de apertura no se sabe si la recogida es suya: se dice y no se ofrece programar otra', async () => {
      const t = con('EN_CLIENTE', [parada])
      t.trabajos = (t.trabajos as Record<string, unknown>[]).map((x) => ({ ...x, abierto_en: null }))
      montar({ tablas: t })
      expect(await screen.findByText(/No se han podido leer las salidas/)).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'Programar recogida' })).toBeNull()
    })
    it('sin trabajos abiertos, la acción principal es abrir uno nuevo de este plan', async () => {
      const t = tablasFicha()
      t.v_trabajos_progreso = t.v_trabajos_progreso.filter((x) => x.estado !== 'ABIERTO')
      montar({ tablas: t })
      const nuevo = await screen.findByRole('link', { name: 'Nuevo trabajo' })
      expect(nuevo).toHaveAttribute('href', '/trabajos/nuevo?plan=9001-01-01')
      expect(nuevo).not.toHaveClass('secundario')
    })
  })

  describe('cerrar el trabajo (#151)', () => {
    const conCierre = (sePuede: boolean | undefined, motivo: string | null = null) => {
      const t = tablasFicha()
      if (sePuede !== undefined) t.v_trabajos_progreso = t.v_trabajos_progreso.map((x) => ({ ...x, se_puede_cerrar: x.estado === 'ABIERTO' ? sePuede : null, motivo_no_cerrable: x.estado === 'ABIERTO' ? motivo : null }))
      return t
    }
    it('sin el dato de la base de datos (migración sin aplicar) no se ofrece cerrar', async () => {
      montar({ tablas: conCierre(undefined) })
      expect(within(await ahora('T-00011')).queryByRole('button', { name: 'Cerrar trabajo' })).toBeNull()
    })

    it('si no se puede, no hay botón apagado: se dice qué falta, con el motivo que da la base de datos', async () => {
      montar({ tablas: conCierre(false, 'Quedan 2 equipos por entregar') })
      const t11 = await ahora('T-00011')
      expect(within(t11).queryByRole('button', { name: 'Cerrar trabajo' })).toBeNull()
      expect(t11).toHaveTextContent('Para cerrar el trabajo · Quedan 2 equipos por entregar')
      expect(screen.queryByRole('group', { name: 'Siguiente paso de T-00003' })).toBeNull()   // ya cerrado
    })

    it('oficina confirma y cierra: fn_trabajo_cerrar con clave, trabajo y nota; un reintento lleva la misma clave', async () => {
      const respuestas = [{ data: null, error: { message: 'Failed to fetch' }, status: 0 }, { data: 11, error: null, status: 200 }]
      const f = montar({ tablas: conCierre(true), perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true },
        rpc: async (fn) => fn === 'fn_trabajo_cerrar' ? respuestas.shift()! : { data: null, error: { code: 'PGRST202' }, status: 404 } })
      await userEvent.click(within(await ahora('T-00011')).getByRole('button', { name: 'Cerrar trabajo' }))
      const form = screen.getByRole('form', { name: 'Cerrar el trabajo 11' })
      await userEvent.type(within(form).getByLabelText(/Nota/), 'Todo entregado')
      await userEvent.click(within(form).getByRole('button', { name: 'Confirmar cierre' }))
      expect(await within(form).findByRole('alert')).toHaveTextContent('puede que no se haya guardado')
      await userEvent.click(within(form).getByRole('button', { name: 'Confirmar cierre' }))
      const llamadas = f.rpc.mock.calls.filter(([n]) => n === 'fn_trabajo_cerrar').map(([, a]) => a as Record<string, unknown>)
      expect(llamadas).toHaveLength(2)
      expect(llamadas[0]).toMatchObject({ p_trabajo_id: 11, p_notas: 'Todo entregado' })
      expect(llamadas[1].p_clave).toBe(llamadas[0].p_clave)
      // Tras cerrar se recarga la ficha.
      expect(await linea('T-00011')).toBeInTheDocument()
    })
  })

  it('teléfono, móvil (#170) y contacto del centro, con enlace para llamar', async () => {
    const tablas = tablasFicha()
    Object.assign((tablas.planes[0] as { centros: Record<string, unknown> }).centros,
      { telefono: '000 000 001', telefono_movil: '000 000 101', contacto: 'Persona ficticia' })
    montar({ tablas })
    expect(await screen.findByRole('link', { name: 'Móvil 000 000 101' })).toHaveAttribute('href', 'tel:000000101')
    expect(screen.getByRole('link', { name: 'Tel. 000 000 001' })).toHaveAttribute('href', 'tel:000000001')
    expect(screen.getByText(/Contacto: Persona ficticia/)).toBeInTheDocument()
  })

  it('dónde están los equipos del centro (#153)', async () => {
    const tablas = tablasFicha()
    Object.assign((tablas.planes[0] as { centros: Record<string, unknown> }).centros, { ubicacion_equipos: 'Planta 1, cuarto técnico' })
    montar({ tablas })
    expect(await screen.findByText('Planta 1, cuarto técnico')).toBeInTheDocument()
    expect(screen.getByText('Dónde están los equipos:')).toBeInTheDocument()
  })
})

describe('Ficha del plan · intercambio y sustitución (#177)', () => {
  it('el historial dice qué equipo entra y cuál sale, y de qué día cuenta el mantenimiento', async () => {
    const t = tablasFicha()
    montar({ perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true }, tablas: {
      ...t,
      usuarios: [{ id: '00000000-0000-4000-8000-000000000001', nombre: 'Técnico ficticio', rol: 'tecnico', activo: true }],
      equipos: [
        { id: 901, modelo: 'Generador ficticio A', numero_serie: 'FIC-0001' },
        { id: 902, modelo: 'Generador ficticio B', numero_serie: 'FIC-0002' },
        { id: 903, modelo: 'Generador ficticio A', numero_serie: 'FIC-0003' },
      ],
      eventos: [...t.eventos,
        { id: 301, tipo: 'trabajo_equipo_intercambiar', tabla: 'trabajo_equipos', registro_id: '21', origen: 'MOVIL', autor: '00000000-0000-4000-8000-000000000001',
          datos: { trabajo_id: 11, plan_id: '9001-01-01', retirado_equipo_id: 901, equipo_dejado_id: 902, fecha_visita: '2026-12-05' },
          ocurrido_en: '2026-12-05T09:00:00Z', registrado_en: '2026-12-05T09:00:00Z' },
        { id: 302, tipo: 'trabajo_equipo_sustituir', tabla: 'trabajo_equipos', registro_id: '21', origen: 'MOVIL',
          datos: { trabajo_id: 11, plan_id: '9001-01-01', equipo_averiado_id: 901, equipo_dejado_id: 903, renueva_plan: false },
          ocurrido_en: '2026-12-05T10:00:00Z', registrado_en: '2026-12-05T10:00:00Z' },
      ] } })
    await screen.findByRole('heading', { name: 'Cronología' })
    expect(screen.getByText(/Intercambio de equipo en la visita/)).toBeInTheDocument()
    expect(screen.getByText('Entra Generador ficticio B · nº FIC-0002 · sale Generador ficticio A · nº FIC-0001 (al almacén) · el mantenimiento cuenta el 05/12/2026 · por Técnico ficticio'))
      .toBeInTheDocument()
    expect(screen.getByText(/Sustitución de equipo en la incidencia/)).toBeInTheDocument()
    expect(screen.getByText('Entra Generador ficticio A · nº FIC-0003 · sale Generador ficticio A · nº FIC-0001 (a reparación) · no renueva el plan · por usuario no identificado'))
      .toBeInTheDocument()
  })
})

describe('Horario y comentarios del centro en la ficha del plan (#188)', () => {
  function conNotas() {
    const t = tablasFicha()
    Object.assign((t.planes[0] as { centros: object }).centros, { id: 1, horario: 'L-V 8:00-14:00', comentario_tecnico: 'Llamar al llegar' })
    return { ...t, centros_notas_oficina: [{ centro_id: 1, comentario_administracion: 'Cliente con pago pendiente ficticio' }] } as unknown as ReturnType<typeof tablasFicha>
  }
  it.each(['oficina', 'administracion'] as const)('%s ve el horario y los dos comentarios', async (rol) => {
    montar({ perfil: { nombre: 'Persona ficticia', rol, activo: true }, tablas: conNotas() })
    expect(await screen.findByText('L-V 8:00-14:00')).toBeInTheDocument()
    expect(screen.getByText('Llamar al llegar')).toBeInTheDocument()
    expect(screen.getByText('Cliente con pago pendiente ficticio')).toBeInTheDocument()
  })
  it('el técnico no entra en la ficha del plan ni se le muestra el comentario de administración', async () => {
    montar({ perfil: { nombre: 'Persona ficticia', rol: 'tecnico', activo: true }, tablas: conNotas() })
    await screen.findByRole('heading', { name: 'Solo para la oficina' })
    expect(document.body).not.toHaveTextContent('Cliente con pago pendiente ficticio')
  })
})
