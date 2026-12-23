// Ruta del día del técnico (#28) con datos ficticios.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { inflateSync } from 'node:zlib'
import { MENSAJES } from '../lib/errores'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { TECNICO, tablasRuta } from '../pruebas/rutaFicticia'
import { RutaDia } from './RutaDia'
import { AlmacenMemoria } from '../lib/cola/almacen'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const tecnico = { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true }

function montar(opciones: Parameters<typeof clienteFalso>[0] = {}, ruta = '/ruta?fecha=2026-12-02') {
  const f = clienteFalso({ sesionInicial: true, perfil: tecnico, tablas: tablasRuta(), ...opciones })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
const paradas = () => screen.getAllByRole('listitem').filter((li) => li.classList.contains('parada'))

describe('Ruta del día', () => {
  it('paradas en el orden de la salida (y sin las de salidas anuladas, de otro día o de otro técnico)', async () => {
    montar()
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const ps = paradas()
    expect(ps).toHaveLength(3)
    expect(ps[0]).toHaveTextContent('Recogida · 09:00')
    expect(ps[1]).toHaveTextContent('Entrega · 12:30')
    expect(ps[1]).toHaveTextContent('Dejar en recepción')
    expect(ps[2]).toHaveTextContent('Aplazada')
    expect(screen.getByText('2 paradas (y 1 aplazada)')).toBeInTheDocument()
  })

  it('21/12: cada parada destaca el CENTRO (a donde va el técnico) y no enseña el cliente; sin centro, el cliente de respaldo', async () => {
    const t = tablasRuta()
    // La entrega (parada 52) sin nombre de centro: se ve el cliente.
    ;(t.paradas.find((p) => p.id === 52)!.planes.centros as { nombre: string | null }).nombre = null
    montar({ tablas: t })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const ps = paradas()
    const destacado = (li: HTMLElement) => li.querySelector('.parada-lugar')?.textContent
    expect(destacado(ps[0])).toBe('Centro ficticio 01')
    expect(ps[0]).not.toHaveTextContent('Cliente ficticio 9001')
    expect(destacado(ps[1])).toBe('Cliente ficticio 9001')
    // También en la aplazada (y en su nombre accesible): el centro, sin el cliente.
    expect(destacado(ps[2])).toBe('Centro ficticio 03')
    expect(ps[2]).not.toHaveTextContent('Cliente ficticio 9001')
    expect(ps[2].getAttribute('aria-label')).toBe('Parada aplazada: Mantenimiento en el centro · Centro ficticio 03')
  })

  // 16/12 · tipos nuevos (13 tipos): el técnico ve la etiqueta «T-xxxxx · Tipo» de cada trabajo en su ruta.
  describe('Tipos de trabajo en la ruta', () => {
    it('la parada con trabajo enlazado dice «T-xxxxx · Tipo» (mantenimiento de siempre y tipos nuevos)', async () => {
      const t = tablasRuta()
      const p53 = t.paradas.find((p) => p.id === 53)!
      p53.accion = 'REPARACION'; p53.trabajo_id = 40                       // un diagnóstico enlazado a una parada que no es de recogida/entrega
      t.trabajos.push({ id: 40, plan_id: '9001-03-01', tipo: 'DIA', estado: 'ABIERTO' })
      montar({ tablas: t })
      await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
      const ps = paradas()
      expect(ps[1]).toHaveTextContent('T-00011 · Mantenimiento')
      expect(ps[2]).toHaveTextContent('T-00040 · Diagnóstico')
      expect(ps[0]).not.toHaveTextContent(/T-000\d\d/)                       // sin trabajo enlazado, sin etiqueta
    })

    it('«Terminar trabajo» solo en los tipos que se cierran desde el móvil y en paradas vigentes', async () => {
      const t = tablasRuta()
      t.paradas.find((p) => p.id === 51)!.trabajo_id = 22                      // recogida con una incidencia enlazada
      t.trabajos.push({ id: 22, plan_id: '9001-01-01', tipo: 'INC', estado: 'ABIERTO' })
      const p53 = t.paradas.find((p) => p.id === 53)!                          // aplazada, con un diagnóstico
      p53.accion = 'REPARACION'; p53.trabajo_id = 40
      t.trabajos.push({ id: 40, plan_id: '9001-03-01', tipo: 'DIA', estado: 'ABIERTO' })
      montar({ tablas: t })
      await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
      const ps = paradas()
      expect(within(ps[0]).getByRole('link', { name: 'Terminar trabajo' })).toHaveAttribute('href', '/trabajos/22/cerrar')
      expect(within(ps[1]).queryByRole('link', { name: 'Terminar trabajo' })).toBeNull()      // mantenimiento: se termina como siempre
      expect(within(ps[2]).queryByRole('link', { name: 'Terminar trabajo' })).toBeNull()      // aplazada: hoy no se hace
    })

    it('con varios trabajos abiertos del plan, cada botón dice el tipo con su nombre (también los nuevos)', async () => {
      const t = tablasRuta()
      t.trabajos.push({ id: 22, plan_id: '9001-01-01', tipo: 'INC', estado: 'ABIERTO' })
      montar({ tablas: t })
      await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
      const grupo = within(paradas()[0]).getByRole('group', { name: /Elegir trabajo/ })
      expect(within(grupo).getByRole('link', { name: /trabajo 21 \(mantenimiento\)/ })).toBeInTheDocument()
      expect(within(grupo).getByRole('link', { name: /trabajo 22 \(incidencia\)/ })).toBeInTheDocument()
    })

    it('un tipo desconocido se enseña con su código', async () => {
      const t = tablasRuta()
      t.trabajos.find((x) => x.id === 11)!.tipo = 'XYZ'
      montar({ tablas: t })
      await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
      expect(paradas()[1]).toHaveTextContent('T-00011 · XYZ')
    })
  })

  // F2: «Ver mapa» y «Navegar» (aprobados por Administración el 15/12): solo enlaces con la dirección.
  describe('F2 · Ver mapa y Navegar', () => {
    const DIR = 'Calle%20Corregida%201%2C%2000001%20Municipio%20ficticio%2C%20Bizkaia'
    it('las dos son enlaces con la dirección codificada, sin clave ni coordenadas', async () => {
      montar()
      await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
      const p1 = paradas()[0]
      const ver = within(p1).getByRole('link', { name: 'Ver mapa' })
      const nav = within(p1).getByRole('link', { name: 'Navegar' })
      expect(ver).toHaveAttribute('href', `https://www.google.com/maps/search/?api=1&query=${DIR}`)
      expect(nav).toHaveAttribute('href', `https://www.google.com/maps/dir/?api=1&destination=${DIR}`)
      for (const a of [ver, nav]) {
        expect(a.getAttribute('href')).not.toMatch(/key=|origin=|@-?\d/)
        expect(a).toHaveAttribute('target', '_blank')
        expect(a).toHaveAttribute('rel', 'noopener noreferrer')      // P2 de #456: la pestaña del mapa no recibe window.opener ni el referrer
      }
    })
    it('pulsarlos no anota nada en la cola ni llama al servidor', async () => {
      const almacen = new AlmacenMemoria()
      const f = clienteFalso({ sesionInicial: true, perfil: tecnico, tablas: tablasRuta() })
      render(<MemoryRouter initialEntries={['/ruta?fecha=2026-12-02']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
      await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
      const p1 = paradas()[0]
      const rpcAntes = f.rpc.mock.calls.length
      for (const nombre of ['Ver mapa', 'Navegar']) {
        const a = within(p1).getByRole('link', { name: nombre })
        a.addEventListener('click', (e) => e.preventDefault())      // jsdom no abre ventanas
        await userEvent.click(a)
      }
      expect(await almacen.todas()).toHaveLength(0)
      expect(f.rpc.mock.calls.length).toBe(rpcAntes)
      expect(within(p1).queryByText(/Salida|Llegada|llegado/i)).toBeNull()
    })
    it('sin dirección no salen, y la tarjeta lo dice', async () => {
      const tablas = tablasRuta()
      Object.assign(tablas.correcciones_centro, [])
      tablas.correcciones_centro.length = 0
      for (const sal of tablas.paradas as unknown as { planes: { centros: Record<string, unknown> } }[])
        Object.assign(sal.planes.centros, { direccion: null, codigo_postal: null, poblacion: null, provincia: null })
      montar({ tablas })
      await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
      const p1 = paradas()[0]
      expect(p1).toHaveTextContent('Sin dirección: llama a la oficina')
      expect(within(p1).queryByRole('link', { name: /Ver mapa|Navegar/ })).toBeNull()
      expect(within(p1).queryByText(/Ver mapa|Navegar/)).toBeNull()      // P2 de #456: ni siquiera el texto (un botón desactivado también contaría)
      expect(within(p1).queryByRole('button', { name: /Ver mapa|Navegar/ })).toBeNull()
    })
    it('una parada cancelada por la oficina no los lleva (las demás sí)', async () => {
      const tablas = tablasRuta()
      Object.assign(tablas.paradas.find((p) => p.id === 51)!, { cancelada_en: '2026-12-02T08:00:00Z' })
      montar({ tablas })
      await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
      const [activa, , cancelada] = paradas()
      expect(within(activa).getByRole('link', { name: 'Ver mapa' })).toBeInTheDocument()
      expect(within(cancelada).queryByRole('link', { name: /Ver mapa|Navegar/ })).toBeNull()
    })
  })

  // F3 (#297, aprobado por el administrador el 15/12): el técnico ordena sus paradas pendientes con `salida_reordenar`.
  describe('F3 · ordenar las paradas', () => {
    type Tablas = ReturnType<typeof tablasRuta>
    const REPUESTA = { data: { estado: 'APLICADA', resultado: 5, conflicto_id: null }, error: null, status: 200 }
    /** Ruta con 4 paradas vigentes (51, 52, 54, 55) y una aplazada (53); el servidor dice que las 4 se pueden mover. */
    function fixture(movibles: number[] | null = [51, 52, 54, 55], arreglar: (t: Tablas) => void = () => {}) {
      const tablas = tablasRuta()
      const base = tablas.paradas.find((p) => p.id === 51)!
      tablas.paradas.push({ ...base, id: 54, orden: 4 } as never, { ...base, id: 55, orden: 5 } as never)
      arreglar(tablas)
      return { tablas, movibles }
    }
    const rpcDe = (movibles: number[] | null, enviar: () => Promise<unknown> | unknown = () => REPUESTA) => async (fn: string) =>
      (fn === 'fn_salida_movibles'
        ? (movibles ? { data: movibles, error: null, status: 200 } : { data: null, error: { message: 'function does not exist', code: '42883' }, status: 404 })
        : await enviar()) as { data: unknown; error: unknown; status: number }
    async function montarF3(o: { movibles?: number[] | null; arreglar?: (t: Tablas) => void; enviar?: () => Promise<unknown> | unknown; antes?: (a: AlmacenMemoria) => Promise<void> } = {}) {
      const { tablas, movibles } = fixture(o.movibles === undefined ? [51, 52, 54, 55] : o.movibles, o.arreglar)
      const almacen = new AlmacenMemoria()
      await o.antes?.(almacen)
      const f = clienteFalso({ sesionInicial: true, perfil: tecnico, tablas, rpc: rpcDe(movibles, o.enviar) })
      render(<MemoryRouter initialEntries={['/ruta?fecha=2026-12-02']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
      await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
      return { almacen, f }
    }
    const pendiente = (id: number, operacion: 'trabajo_recoger' | 'parada_posponer', args: Record<string, unknown>) => ({
      clave: `00000000-0000-4000-8000-00000000f3${id}`, operacion, args, hecho_en: '2026-12-02T07:30:00Z', usuario_id: TECNICO,
      descripcion: 'ficticia', orden: id, estado: 'PENDIENTE' as const, intentos: 0 })
    const sinRed = () => ({ data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 })
    const ordenarYa = async () => { await userEvent.click(await screen.findByRole('button', { name: /Ordenar paradas/ })) }
    const subir = (n: number) => userEvent.click(screen.getByRole('button', { name: new RegExp(`^Subir parada ${n} `) }))
    const bajar = (n: number) => userEvent.click(screen.getByRole('button', { name: new RegExp(`^Bajar parada ${n} `) }))

    it('con movibles ofrece «Ordenar paradas»; sin ellas (base antigua o sin la función) no', async () => {
      await montarF3()
      expect(await screen.findByRole('button', { name: /Ordenar paradas/ })).toBeInTheDocument()
      cleanup()
      await montarF3({ movibles: null })
      expect(screen.queryByRole('button', { name: /Ordenar paradas/ })).toBeNull()
      expect(paradas()).toHaveLength(5)      // la ruta sale como siempre (4 vigentes y la aplazada)
    })
    it('una sola movible no se ordena', async () => {
      await montarF3({ movibles: [51] })
      expect(screen.queryByRole('button', { name: /Ordenar paradas/ })).toBeNull()
    })
    it('Subir y Bajar cambian el orden; «Guardar orden» sigue desactivado hasta que hay cambios; en los extremos no se puede mover', async () => {
      await montarF3()
      await ordenarYa()
      expect(screen.getByRole('button', { name: 'Guardar orden' })).toBeDisabled()
      expect(screen.getByRole('button', { name: /^Subir parada 1 / })).toBeDisabled()
      expect(screen.getByRole('button', { name: /^Bajar parada 4 / })).toBeDisabled()
      await bajar(1)
      expect(screen.getByRole('button', { name: 'Guardar orden' })).toBeEnabled()
      await subir(2)      // vuelve a su sitio
      expect(screen.getByRole('button', { name: 'Guardar orden' })).toBeDisabled()
    })
    it('Guardar anota salida_reordenar con «antes» y «nuevo» como espera el servidor, y lo envía por fn_movil_enviar', async () => {
      const { almacen, f } = await montarF3()
      await ordenarYa()
      await bajar(1)
      await userEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
      await waitFor(async () => expect((await almacen.todas())[0]?.estado).toBe('REGISTRADA'))
      const [a] = await almacen.todas()
      expect(a).toMatchObject({ operacion: 'salida_reordenar', args: { salida_id: 5, antes: [51, 52, 54, 55], nuevo: [52, 51, 54, 55] } })
      const envio = f.rpc.mock.calls.find((c) => c[0] === 'fn_movil_enviar')!
      expect(envio[1]).toMatchObject({ p_clave: a.clave, p_operacion: 'salida_reordenar', p_args: { salida_id: 5, antes: [51, 52, 54, 55], nuevo: [52, 51, 54, 55] } })
      expect(screen.queryByRole('region', { name: 'Ordenar paradas' })).toBeNull()      // vuelve a la ruta
    })
    it('la aplazada, la cancelada y la empezada en este móvil no se mueven y se dice', async () => {
      await montarF3({ movibles: [51, 52, 54, 55],
        arreglar: (t) => { Object.assign(t.paradas.find((p) => p.id === 55)!, { cancelada_en: '2026-12-02T08:00:00Z' }) },
        antes: async (a) => { await a.guardar(pendiente(1, 'trabajo_recoger', { trabajo_id: 21, fecha: '2026-12-02', parada_id: 51 })) },
        enviar: sinRed })      // sin red: sigue pendiente de enviar
      await ordenarYa()
      const lista = within(screen.getByRole('region', { name: 'Ordenar paradas' }))
      expect(lista.queryByRole('button', { name: /^(Subir|Bajar) parada 1 / })).toBeNull()                 // la 51 está empezada (anotada aquí)
      expect(lista.getByText('Empezada: se queda en su sitio')).toBeInTheDocument()
      expect(lista.getAllByRole('listitem')).toHaveLength(3)                                 // 51 (fija), 52 y 54; ni la aplazada 53 ni la cancelada 55
      expect(lista.getByText('2 paradas aplazadas o canceladas quedan aparte: no se mueven.')).toBeInTheDocument()
      expect(lista.getByRole('button', { name: /^Subir parada 2 / })).toBeDisabled()        // la 52 es la primera movible
      await userEvent.click(lista.getByRole('button', { name: /^Bajar parada 2 / }))
      expect(lista.getAllByRole('listitem').map((li) => li.textContent)[0]).toMatch(/Recogida/)      // la fija sigue la primera
    })
    it('«antes» descuenta lo empezado o pospuesto en este móvil y «nuevo» lleva las mismas paradas', async () => {
      const { almacen } = await montarF3({
        antes: async (a) => { await a.guardar(pendiente(1, 'parada_posponer', { parada_id: 54, motivo: 'CENTRO_CERRADO' })) },
        enviar: sinRed })
      await ordenarYa()
      await bajar(1)
      await userEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
      await waitFor(async () => expect((await almacen.todas()).some((a) => a.operacion === 'salida_reordenar')).toBe(true))
      const a = (await almacen.todas()).find((x) => x.operacion === 'salida_reordenar')!
      expect(a.args).toEqual({ salida_id: 5, antes: [51, 52, 55], nuevo: [52, 51, 55] })
    })
    it('sin conexión el orden queda anotado y se ve aplicado, diciendo que está pendiente; al volver la red se envía con la misma clave', async () => {
      let red = false
      const { almacen } = await montarF3({ enviar: () => (red ? REPUESTA : sinRed()) })
      await ordenarYa()
      await bajar(1)
      await userEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
      expect(await screen.findByText('Orden de las paradas anotado en este móvil: pendiente de enviar.')).toBeInTheDocument()
      const [a] = await almacen.todas()
      expect(a.estado).toBe('PENDIENTE')
      // la ruta ya se ve con el orden nuevo: la parada 1 es la entrega (antes era la 2)
      expect(paradas()[0]).toHaveTextContent('Entrega')
      expect(paradas()[1]).toHaveTextContent('Recogida')
      // otra vez ordenar parte del orden ya anotado, no del leído
      await ordenarYa()
      await bajar(1)
      expect(screen.getByRole('button', { name: 'Guardar orden' })).toBeEnabled()
      red = true
    })
    it('«La ruta ha cambiado»: el rechazo del servidor se explica y la ruta se queda como la leyó de la oficina', async () => {
      const motivo = 'La ruta ha cambiado desde que la abriste: actualízala y vuelve a ordenar'
      const { almacen } = await montarF3({ enviar: () => ({ data: null, error: { message: motivo, code: 'P0001' }, status: 400 }) })
      await ordenarYa()
      await bajar(1)
      await userEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('No se aplicó el orden que anotaste: la ruta había cambiado. Pulsa «Actualizar» y vuelve a ordenar.'))
      const alerta = screen.getByRole('alert')
      expect(within(alerta).getByRole('link', { name: 'Ver anotaciones' })).toHaveAttribute('href', '/anotaciones')
      expect((await almacen.todas())[0]).toMatchObject({ estado: 'RECHAZADA', ultimo_error: motivo })      // no se borra
      expect(paradas()[0]).toHaveTextContent('Recogida')      // la rechazada no se ve aplicada
      expect(screen.queryByText(/pendiente de enviar/)).toBeNull()
    })
    it('un orden nuevo posterior retira el aviso del rechazado', async () => {
      await montarF3({ antes: async (a) => {
        await a.guardar({ clave: '00000000-0000-4000-8000-00000000f3a1', operacion: 'salida_reordenar', args: { salida_id: 5, antes: [51, 52, 54, 55], nuevo: [52, 51, 54, 55] },
          hecho_en: '2026-12-02T07:30:00Z', usuario_id: TECNICO, descripcion: 'ficticia', orden: 1, estado: 'RECHAZADA', intentos: 1,
          ultimo_error: 'La ruta ha cambiado desde que la abriste' })
      } })
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('la ruta había cambiado'))
      await ordenarYa()
      await bajar(1)
      await userEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    })
    it('Cancelar sale de la lista sin anotar nada', async () => {
      const { almacen } = await montarF3()
      await ordenarYa()
      await bajar(1)
      await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
      expect(screen.queryByRole('region', { name: 'Ordenar paradas' })).toBeNull()
      expect(await almacen.todas()).toHaveLength(0)
    })
  })

  // F1 (#310): la oficina cancela una parada; el móvil la lee (`cancelada_en`) y no la trata como pendiente.
  it('una parada cancelada por la oficina no es pendiente: va aparte, sin número ni botones, y no cuenta', async () => {
    const tablas = tablasRuta()
    Object.assign(tablas.paradas.find((p) => p.id === 51)!, { cancelada_en: '2026-12-02T08:00:00Z' })
    montar({ tablas })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const ps = paradas()
    expect(ps).toHaveLength(3)
    expect(ps[0]).toHaveTextContent('Entrega · 12:30')
    expect(ps[0].querySelector('.parada-num')).toHaveTextContent('1')
    expect(ps[1].getAttribute('aria-label')).toMatch(/^Parada aplazada:/)
    const c = ps[2]
    expect(c.getAttribute('aria-label')).toMatch(/^Parada cancelada por la oficina: Recogida/)
    expect(c.querySelector('.parada-num')).toHaveTextContent('–')
    expect(c).toHaveTextContent('Cancelada por la oficina')
    expect(c.previousElementSibling).toHaveTextContent('Canceladas por la oficina: no se hacen')
    expect(within(c).queryByRole('link', { name: /Registrar|Ver mapa|Navegar|Llamar/ })).toBeNull()
    expect(within(c).queryByRole('button', { name: /Posponer/ })).toBeNull()
    expect(screen.getByText('1 parada (y 1 aplazada) · 1 cancelada por la oficina')).toBeInTheDocument()
  })

  it('P2 de #441: si el técnico ya anotó algo sin enviar y la oficina cancela esa parada, la tarjeta lo dice', async () => {
    const tablas = tablasRuta()
    Object.assign(tablas.paradas.find((p) => p.id === 51)!, { cancelada_en: '2026-12-02T08:00:00Z' })
    const almacen = new AlmacenMemoria()
    await almacen.guardar({ clave: '00000000-0000-4000-8000-0000000002c1', operacion: 'trabajo_recoger',
      args: { trabajo_id: 21, fecha: '2026-12-02', parada_id: 51 }, hecho_en: '2026-12-02T07:30:00Z', usuario_id: '00000000-0000-4000-8000-000000000001',
      descripcion: 'ficticia · recogida', orden: 1, estado: 'PENDIENTE', intentos: 0 })
    const f = clienteFalso({ sesionInicial: true, perfil: tecnico, tablas, rpc: async () => ({ data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }) })
    render(<MemoryRouter initialEntries={['/ruta?fecha=2026-12-02']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const c = paradas()[2]
    expect(c.getAttribute('aria-label')).toMatch(/^Parada cancelada por la oficina: Recogida/)
    expect(await within(c).findByText(/Tienes algo anotado sin enviar en esta parada/)).toBeInTheDocument()
    expect(within(c).getByRole('link', { name: 'Ver anotaciones' })).toHaveAttribute('href', '/anotaciones')
    expect(within(c).queryByRole('link', { name: /Registrar/ })).toBeNull()
    expect((await almacen.todas()).map((a) => a.estado)).toEqual(['PENDIENTE'])      // la anotación se conserva
    // Las otras paradas no llevan ese aviso.
    expect(paradas()[0]).not.toHaveTextContent('anotado sin enviar')
  })

  it.each([
    ['REGISTRADA', /Consta algo anotado y enviado en esta parada aunque la oficina la haya cancelado/],
    ['CONFLICTO', /quedó en conflicto con la oficina/],
    ['RECHAZADA', /fue rechazado/],
  ] as const)('P2-2 de #450: la parada cancelada avisa también si lo anotado quedó %s', async (estado, texto) => {
    const tablas = tablasRuta()
    Object.assign(tablas.paradas.find((p) => p.id === 51)!, { cancelada_en: '2026-12-02T08:00:00Z' })
    const almacen = new AlmacenMemoria()
    await almacen.guardar({ clave: '00000000-0000-4000-8000-0000000002c2', operacion: 'trabajo_recoger',
      args: { trabajo_id: 21, fecha: '2026-12-02', parada_id: 51 }, hecho_en: '2026-12-02T07:30:00Z', usuario_id: '00000000-0000-4000-8000-000000000001',
      descripcion: 'ficticia · recogida', orden: 1, estado, intentos: 0 })
    const f = clienteFalso({ sesionInicial: true, perfil: tecnico, tablas, rpc: async () => ({ data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }) })
    render(<MemoryRouter initialEntries={['/ruta?fecha=2026-12-02']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const c = paradas()[2]
    expect(await within(c).findByText(texto)).toBeInTheDocument()
    expect(within(c).getByRole('link', { name: 'Ver anotaciones' })).toHaveAttribute('href', '/anotaciones')
    expect(screen.queryByText(/sin enviar en esta parada/)).toBeNull()
  })

  describe('F1d/F1e: «Hecho», «Resultado» y «No realizado» no llevan parada_id: se relacionan por acción, trabajo y fecha', () => {
    type Tablas = ReturnType<typeof tablasRuta>
    const CANCELADA = { cancelada_en: '2026-12-02T08:00:00Z' }
    const paradaDe = (t: Tablas, id: number) => t.paradas.find((p) => p.id === id)!
    /** Monta la ruta con las paradas `canceladas` y UNA anotación sin parada_id; devuelve las tarjetas canceladas por su acción. */
    async function escenario(canceladas: number[], operacion: string, trabajoId: number, estado: 'PENDIENTE' | 'RECHAZADA' = 'PENDIENTE',
      arreglar: (t: Tablas) => void = () => {}, fecha = '2026-12-02') {
      const tablas = tablasRuta()
      tablas.trabajos.push({ id: 31, plan_id: '9001-03-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO' })   // el trabajo del centro 3 (sin trabajo_id en su parada)
      arreglar(tablas)
      for (const id of canceladas) Object.assign(paradaDe(tablas, id), CANCELADA)
      const almacen = new AlmacenMemoria()
      await almacen.guardar({ clave: '00000000-0000-4000-8000-0000000002d1', operacion: operacion as never, args: { trabajo_id: trabajoId, fecha },
        hecho_en: '2026-12-02T07:30:00Z', usuario_id: '00000000-0000-4000-8000-000000000001', descripcion: 'ficticia', orden: 1, estado, intentos: 0 })
      const f = clienteFalso({ sesionInicial: true, perfil: tecnico, tablas, rpc: async () => ({ data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }) })
      render(<MemoryRouter initialEntries={['/ruta?fecha=2026-12-02']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
      await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
      const canceladasLi = paradas().filter((li) => /cancelada por la oficina/.test(li.getAttribute('aria-label') ?? ''))
      const por = (accion: RegExp) => canceladasLi.filter((li) => accion.test(li.getAttribute('aria-label') ?? ''))
      return { por, canceladasLi }
    }
    const AVISO = /anotado sin enviar en esta parada/

    it.each(['trabajo_equipo_terminar', 'trabajo_registrar_resultado', 'trabajo_no_realizado'])('Mantenimiento en el centro: %s pendiente (trabajo por el plan) → la tarjeta cancelada lo dice', async (op) => {
      const { por } = await escenario([53], op, 31)
      expect(await within(por(/Mantenimiento en el centro/)[0]).findByText(AVISO)).toBeInTheDocument()
    })
    it('Entrega: el resultado sí se relaciona (se registra desde Entrega); «Hecho» y «No realizado» no', async () => {
      const { por } = await escenario([52], 'trabajo_registrar_resultado', 11)
      expect(await within(por(/Entrega/)[0]).findByText(AVISO)).toBeInTheDocument()
      cleanup()
      for (const op of ['trabajo_equipo_terminar', 'trabajo_no_realizado']) {
        const { por: p2 } = await escenario([52], op, 11)
        expect(within(p2(/Entrega/)[0]).queryByText(/anotado|Consta algo|rechazado|conflicto/)).toBeNull()
        cleanup()
      }
    })
    it('Recogida: ninguna de esas operaciones se relaciona con la recogida cancelada', async () => {
      for (const op of ['trabajo_equipo_terminar', 'trabajo_registrar_resultado', 'trabajo_no_realizado']) {
        const { por } = await escenario([51], op, 21)
        expect(within(por(/Recogida/)[0]).queryByText(/anotado|Consta algo|rechazado|conflicto/)).toBeNull()
        cleanup()
      }
    })
    it('rechazada también se dice', async () => {
      const { por } = await escenario([52], 'trabajo_registrar_resultado', 11, 'RECHAZADA')
      expect(await within(por(/Entrega/)[0]).findByText(/fue rechazado/)).toBeInTheDocument()
    })
    it('si otra parada VIGENTE es del mismo trabajo, no se afirma nada (no se sabe de cuál es)', async () => {
      const { por } = await escenario([52], 'trabajo_registrar_resultado', 11, 'PENDIENTE', (t) => { Object.assign(paradaDe(t, 51), { trabajo_id: 11 }) })
      expect(within(por(/Entrega/)[0]).queryByText(/anotado|Consta algo|rechazado|conflicto/)).toBeNull()
    })
    it('otra parada CANCELADA del mismo trabajo no cuenta como «otra vigente»: la entrega cancelada sí avisa', async () => {
      const { por } = await escenario([51, 52], 'trabajo_registrar_resultado', 11, 'PENDIENTE', (t) => { Object.assign(paradaDe(t, 51), { trabajo_id: 11 }) })
      expect(await within(por(/Entrega/)[0]).findByText(AVISO)).toBeInTheDocument()
    })
    const sinAviso = (li: HTMLElement) => expect(within(li).queryByText(/anotado|Consta algo|rechazado|conflicto/)).toBeNull()
    it('dos canceladas del mismo trabajo y acción, ambas enlazadas: avisa SOLO la primera de la ruta (se comprueba en qué tarjeta)', async () => {
      const { por } = await escenario([52, 54], 'trabajo_registrar_resultado', 11, 'PENDIENTE', (t) => {
        t.paradas.push({ ...paradaDe(t, 52), id: 54, orden: 4 })      // la 52 (orden 2) va antes
      })
      const [primera, segunda] = por(/Entrega/)
      expect(await within(primera).findByText(AVISO)).toBeInTheDocument()
      sinAviso(segunda)
    })
    it('R-028 (1)/(2): la ambigua (sin trabajo_id, por el plan) va antes pero gana la enlazada con el trabajo_id de la anotación', async () => {
      const { por } = await escenario([52, 54], 'trabajo_registrar_resultado', 11, 'PENDIENTE', (t) => {
        t.paradas.push({ ...paradaDe(t, 52), id: 54, orden: 0, trabajo_id: null } as never)   // plan 9001-02-01: su trabajo sale del plan, y va primera
      })
      const [ambigua, enlazada] = por(/Entrega/)
      expect(await within(enlazada).findByText(AVISO)).toBeInTheDocument()
      sinAviso(ambigua)
    })
    it('R-028 (3): Centro y Entrega canceladas del mismo trabajo, la Entrega enlazada: el mismo resultado avisa solo en la Entrega', async () => {
      const { por, canceladasLi } = await escenario([52, 53], 'trabajo_registrar_resultado', 31, 'PENDIENTE', (t) => {
        Object.assign(paradaDe(t, 52), { trabajo_id: 31 })              // la entrega enlazada al 31
        Object.assign(paradaDe(t, 53), { orden: 1 })                    // el centro (trabajo 31 por el plan) va antes
      })
      expect(canceladasLi).toHaveLength(2)
      expect(await within(por(/Entrega/)[0]).findByText(AVISO)).toBeInTheDocument()
      sinAviso(por(/Mantenimiento en el centro/)[0])
    })
    it('R-028 (3): Centro y Entrega canceladas del mismo trabajo, ninguna enlazada: avisa solo la primera de la ruta (el centro)', async () => {
      const { por } = await escenario([52, 53], 'trabajo_registrar_resultado', 11, 'PENDIENTE', (t) => {
        Object.assign(paradaDe(t, 52), { trabajo_id: null })            // la entrega, por el plan 9001-02-01 → trabajo 11
        Object.assign(paradaDe(t, 53), { plan_id: '9001-02-01', orden: 1 })   // el centro, mismo plan, va antes
      })
      expect(await within(por(/Mantenimiento en el centro/)[0]).findByText(AVISO)).toBeInTheDocument()
      sinAviso(por(/Entrega/)[0])
    })
    it('una cancelada anterior de la misma acción pero de OTRO trabajo no le quita el aviso a la que corresponde', async () => {
      const { por } = await escenario([52, 54], 'trabajo_registrar_resultado', 11, 'PENDIENTE', (t) => {
        t.paradas.push({ ...paradaDe(t, 52), id: 54, orden: 0, trabajo_id: 12 } as never)     // va antes en la ruta, es otro trabajo
      })
      const [antes, la11] = por(/Entrega/)
      expect(within(antes).queryByText(/anotado|Consta algo|rechazado|conflicto/)).toBeNull()
      expect(await within(la11).findByText(AVISO)).toBeInTheDocument()
    })
    it('la anotación de OTRO trabajo no se relaciona con la parada cancelada', async () => {
      const { por } = await escenario([52, 53], 'trabajo_registrar_resultado', 99)
      expect(within(por(/Entrega/)[0]).queryByText(/anotado|Consta algo|rechazado|conflicto/)).toBeNull()
      expect(within(por(/Mantenimiento en el centro/)[0]).queryByText(/anotado|Consta algo|rechazado|conflicto/)).toBeNull()
    })
    it('de otro día no cuenta', async () => {
      await escenario([52], 'trabajo_registrar_resultado', 11, 'PENDIENTE', () => {}, '2026-11-30')
      expect(screen.queryByText(AVISO)).toBeNull()
    })
  })

  it('una parada cancelada sin nada anotado no lleva el aviso de «anotado sin enviar»', async () => {
    const tablas = tablasRuta()
    Object.assign(tablas.paradas.find((p) => p.id === 51)!, { cancelada_en: '2026-12-02T08:00:00Z' })
    montar({ tablas })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    expect(screen.queryByText(/anotado sin enviar/)).toBeNull()
  })

  it('una parada cancelada y aplazada se dice cancelada, no aplazada', async () => {
    const tablas = tablasRuta()
    Object.assign(tablas.paradas.find((p) => p.id === 53)!, { cancelada_en: '2026-12-02T08:00:00Z' })
    montar({ tablas })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const ps = paradas()
    expect(ps[2].getAttribute('aria-label')).toMatch(/^Parada cancelada por la oficina: Mantenimiento en el centro/)
    expect(screen.getByText('2 paradas · 1 cancelada por la oficina')).toBeInTheDocument()
  })

  it('con una base sin cancelada_en (aún sin la 070000) la ruta carga igual, sin canceladas', async () => {
    const f = montar({ sinColumna: { tabla: 'paradas', columna: 'cancelada_en' } })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    expect(paradas()).toHaveLength(3)
    expect(screen.getByText('2 paradas (y 1 aplazada)')).toBeInTheDocument()
    expect(screen.queryByText(/cancelada/i)).toBeNull()
    expect(f.cliente.from).toHaveBeenCalledWith('paradas')
  })

  it('una base sin motivos de aplazamiento ni cancelada_en también carga (se quitan una a una)', async () => {
    montar({ paradasSinMotivo: true, sinColumna: { tabla: 'paradas', columna: 'cancelada_en' } })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    expect(paradas()).toHaveLength(3)
  })

  it('otro error de la lectura de paradas no se toma por «falta la columna»: se muestra', async () => {
    montar({ sinColumna: { tabla: 'paradas', columna: 'orden' } })
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/orden|does not exist|No se pudo|error/i))
    expect(screen.queryAllByRole('listitem').filter((li) => li.classList.contains('parada'))).toHaveLength(0)
  })

  it('la cabecera dice «aplazadas» en plural cuando son dos o más', async () => {
    const tablas = tablasRuta()
    tablas.paradas.find((p) => p.id === 51)!.confirmacion = 'APLAZADA'
    montar({ tablas })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    expect(screen.getByText('1 parada (y 2 aplazadas)')).toBeInTheDocument()
  })

  it('las aplazadas van al final, aparte y sin número; «Navegar» lleva la flecha de mapas', async () => {
    const tablas = tablasRuta()
    tablas.paradas.find((p) => p.id === 53)!.orden = 0      // la oficina la dejó la primera
    montar({ tablas })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const ps = paradas()
    expect(ps).toHaveLength(3)
    expect(ps[0]).toHaveTextContent('Recogida · 09:00')
    expect(ps[0].querySelector('.parada-num')).toHaveTextContent('1')
    expect(ps[1].querySelector('.parada-num')).toHaveTextContent('2')
    expect(ps[2].getAttribute('aria-label')).toMatch(/^Parada aplazada: Mantenimiento en el centro/)
    expect(ps[2].querySelector('.parada-num')).toHaveTextContent('–')
    expect(ps[2].previousElementSibling).toHaveTextContent('Aplazadas: hoy no se hacen')
    expect(ps[0]).toHaveTextContent('Sin confirmar')       // pendiente: se dice, no se calla
    const icono = within(ps[0]).getByRole('link', { name: 'Navegar' }).querySelector('svg path')
    expect(icono).toHaveAttribute('d', 'M3 11 22 2 13 21 11 13Z')
  })

  it('dirección corregida y enlace a Google Maps sin API; llamar si hay teléfono', async () => {
    montar()
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const [p1, p2] = paradas()
    expect(p1).toHaveTextContent('Calle Corregida 1, 00001 Municipio ficticio, Bizkaia')
    const mapa = within(p1).getByRole('link', { name: 'Navegar' })
    expect(mapa).toHaveAttribute('href', 'https://www.google.com/maps/dir/?api=1&destination=Calle%20Corregida%201%2C%2000001%20Municipio%20ficticio%2C%20Bizkaia')
    expect(within(p1).queryByRole('link', { name: 'Llamar' })).not.toBeInTheDocument()
    expect(within(p2).getByRole('link', { name: 'Llamar' })).toHaveAttribute('href', 'tel:000000002')
  })

  it('P2-2 de #400: dos aplazadas no comparten nombre accesible', async () => {
    const tablas = tablasRuta()
    tablas.paradas.find((p) => p.id === 51)!.confirmacion = 'APLAZADA'
    montar({ tablas })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const etiquetas = paradas().map((li) => li.getAttribute('aria-label') ?? '').filter((e) => e.startsWith('Parada aplazada'))
    expect(etiquetas).toHaveLength(2)
    expect(new Set(etiquetas).size).toBe(2)
  })

  it('una recogida con trabajo lleva a su pantalla de recogida; sin trabajo, entregas y aplazadas, no', async () => {
    const tablas = tablasRuta()
    tablas.paradas.find((p) => p.id === 51)!.trabajo_id = 21
    montar({ tablas })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const [p1, p2, p3] = paradas()
    expect(within(p1).getByRole('link', { name: 'Registrar recogida' })).toHaveAttribute('href', '/trabajos/21/recogida?parada=51')
    expect(within(p2).queryByRole('link', { name: 'Registrar recogida' })).toBeNull()     // entrega
    expect(within(p2).getByRole('link', { name: 'Registrar entrega' })).toHaveAttribute('href', '/trabajos/11/entrega?parada=52')
    expect(within(p1).queryByRole('link', { name: 'Registrar entrega' })).toBeNull()
    expect(within(p3).queryByRole('link', { name: 'Registrar recogida' })).toBeNull()     // aplazada
    await userEvent.click(within(p1).getByRole('link', { name: 'Registrar recogida' }))
    expect(await screen.findByRole('heading', { name: /trabajo 21/i })).toBeInTheDocument()   // ya en la pantalla de recogida
  })

  describe('#283: lo ya registrado en la parada (opción B)', () => {
    const conProgreso = (equipos: { trabajo_id: number; cantidad: number; situacion: string }[], alcance: Record<number, number | null>) => {
      const tablas = tablasRuta() as ReturnType<typeof tablasRuta> & Record<string, unknown[]>
      tablas.trabajo_equipos = equipos.map((e, i) => ({ id: 900 + i, anulado: false, ...e }))
      tablas.v_trabajos_progreso = Object.entries(alcance).map(([id, a]) => ({ trabajo_id: Number(id), alcance_vigente: a }))
      return tablas
    }

    it('recogida a medias: «Recogida registrada (2 de 3)» y «Registrar más», sin el botón de siempre', async () => {
      montar({ tablas: conProgreso([{ trabajo_id: 21, cantidad: 2, situacion: 'RECOGIDO' }, { trabajo_id: 21, cantidad: 1, situacion: 'EN_CLIENTE' }], { 21: 3 }) })
      await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
      const [p1] = paradas()
      expect(within(p1).getByText('Recogida registrada (2 de 3)')).toBeInTheDocument()
      expect(within(p1).getByRole('link', { name: 'Registrar más' })).toHaveAttribute('href', '/trabajos/21/recogida?parada=51')
      expect(within(p1).queryByRole('link', { name: 'Registrar recogida' })).toBeNull()
    })

    it('recogida completa: «Ver o corregir»; sin nada registrado, el botón de siempre', async () => {
      montar({ tablas: conProgreso([{ trabajo_id: 21, cantidad: 3, situacion: 'EN_TALLER' }], { 21: 3 }) })
      await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
      const [p1, p2] = paradas()
      expect(within(p1).getByText('Recogida registrada (3 de 3)')).toBeInTheDocument()
      expect(within(p1).getByRole('link', { name: 'Ver o corregir' })).toHaveAttribute('href', '/trabajos/21/recogida?parada=51')
      expect(within(p2).getByRole('link', { name: 'Registrar entrega' })).toBeInTheDocument()     // la entrega no tiene nada aún
    })

    // P1 de #291: 1 de 2 confirmado y el segundo registro en la cola. Se ven las dos cosas; al sincronizar,
    // una sola confirmación (2 de 2) y se retira el aviso. Recogida y entrega.
    for (const caso of [
      { accion: 'entrega', trabajo: 11, operacion: 'trabajo_entregar' as const, antes: 'ENTREGADO', despues: 'ENTREGADO', resto: 'TERMINADO', i: 1,
        confirmado: 'Entrega registrada (1 de 2)', aviso: 'otra entrega anotada, pendiente de enviar', final: 'Entrega registrada (2 de 2)' },
      { accion: 'recogida', trabajo: 21, operacion: 'trabajo_recoger' as const, antes: 'RECOGIDO', despues: 'RECOGIDO', resto: 'EN_CLIENTE', i: 0,
        confirmado: 'Recogida registrada (1 de 2)', aviso: 'otra recogida anotada, pendiente de enviar', final: 'Recogida registrada (2 de 2)' },
    ]) {
      it(`${caso.accion}: 1 de 2 confirmado + otro en la cola → progreso y pendiente; al sincronizar, 2 de 2 y sin aviso`, async () => {
        const tablas = conProgreso([{ trabajo_id: caso.trabajo, cantidad: 1, situacion: caso.antes },
          { trabajo_id: caso.trabajo, cantidad: 1, situacion: caso.resto }], { [caso.trabajo]: 2 })
        const almacen = new AlmacenMemoria()
        await almacen.guardar({ clave: '00000000-0000-4000-8000-0000000002a1', operacion: caso.operacion,
          args: { trabajo_id: caso.trabajo, fecha: '2026-12-02' }, hecho_en: '2026-12-02T10:00:00Z', usuario_id: '00000000-0000-4000-8000-000000000001',
          descripcion: `ficticia · ${caso.accion}`, orden: 1, estado: 'PENDIENTE', intentos: 0 })
        let conRed = false
        const f = clienteFalso({ sesionInicial: true, perfil: tecnico, tablas, rpc: async (fn) => {
          if (fn !== 'fn_movil_enviar') return { data: null, error: null, status: 200 }
          if (!conRed) return { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
          // El servidor aplica la anotación: el segundo equipo pasa a la situación de la acción.
          ;(tablas.trabajo_equipos[1] as { situacion: string }).situacion = caso.despues
          return { data: { estado: 'APLICADA', resultado: 1, conflicto_id: null }, error: null, status: 200 }
        } })
        render(<MemoryRouter initialEntries={['/ruta?fecha=2026-12-02']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
        await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
        const parada = () => paradas()[caso.i]
        const estado = await within(parada()).findByText(new RegExp(caso.confirmado.replace(/[()]/g, '\\$&')))
        expect(estado).toHaveTextContent(`${caso.confirmado} · ${caso.aviso}`)
        expect(within(parada()).getByRole('link', { name: 'Registrar más' })).toBeInTheDocument()
        // Vuelve la red: la cola envía, la anotación queda registrada y la ruta se vuelve a leer.
        conRed = true
        await act(async () => { window.dispatchEvent(new Event('online')) })
        await waitFor(() => expect(within(parada()).getByText(caso.final)).toBeInTheDocument())
        expect(within(parada()).queryByText(new RegExp(caso.aviso))).toBeNull()
        expect(within(parada()).getAllByText(/registrada \(/)).toHaveLength(1)                  // una sola confirmación
        expect(within(parada()).getByRole('link', { name: 'Ver o corregir' })).toBeInTheDocument()
        expect((await almacen.todas()).map((a) => a.estado)).toEqual(['REGISTRADA'])
      })
    }

    it('#362 (dictamen R13): 1 entregado, otro a medias y la entrega en la cola → aviso, acceso a su estado y taller; sin «Registrar más»', async () => {
      // El servidor ya aplicó la entrega del único terminado pero se perdió la respuesta: la cola sigue PENDIENTE.
      const tablas = conProgreso([{ trabajo_id: 11, cantidad: 1, situacion: 'ENTREGADO' }, { trabajo_id: 11, cantidad: 1, situacion: 'PARCIAL' }], { 11: 2 })
      const almacen = new AlmacenMemoria()
      await almacen.guardar({ clave: '00000000-0000-4000-8000-0000000002b1', operacion: 'trabajo_entregar',
        args: { trabajo_id: 11, fecha: '2026-12-02', filas: [1] }, hecho_en: '2026-12-02T10:00:00Z', usuario_id: '00000000-0000-4000-8000-000000000001',
        descripcion: 'ficticia · entrega', orden: 1, estado: 'PENDIENTE', intentos: 0 })
      const f = clienteFalso({ sesionInicial: true, perfil: tecnico, tablas, rpc: async (fn) => fn !== 'fn_movil_enviar'
        ? { data: null, error: null, status: 200 } : { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } })
      render(<MemoryRouter initialEntries={['/ruta?fecha=2026-12-02']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
      await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
      const p2 = () => paradas()[1]
      expect(await within(p2()).findByText('Entrega registrada (1 de 2) · otra entrega anotada, pendiente de enviar')).toBeInTheDocument()
      expect(within(p2()).queryByRole('link', { name: 'Registrar más' })).toBeNull()
      expect(within(p2()).getByRole('link', { name: 'Ver la entrega anotada' })).toHaveAttribute('href', '/trabajos/11/entrega?parada=52')   // #310: con la visita
      expect(within(p2()).getByRole('link', { name: 'Lo que falta sigue en el taller' })).toHaveAttribute('href', '/taller')
      expect((await almacen.todas()).map((a) => a.estado)).toEqual(['PENDIENTE'])          // la anotación se conserva
    })

    it('#362 (dictamen R13): nada entregado y solo trabajo a medias → no se ofrece entregar, se deriva al taller', async () => {
      montar({ tablas: conProgreso([{ trabajo_id: 11, cantidad: 2, situacion: 'PARCIAL' }], { 11: 2 }) })
      await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
      const [, p2] = paradas()
      expect(within(p2).getByText('Nada terminado para entregar todavía')).toBeInTheDocument()
      expect(within(p2).queryByRole('link', { name: 'Registrar más' })).toBeNull()
      expect(within(p2).queryByRole('link', { name: 'Ver la entrega anotada' })).toBeNull()
      expect(within(p2).getByRole('link', { name: 'Lo que falta sigue en el taller' })).toHaveAttribute('href', '/taller')
    })

    it('entrega a medias: «Entrega registrada (1 de 2)» y «Registrar más»', async () => {
      montar({ tablas: conProgreso([{ trabajo_id: 11, cantidad: 1, situacion: 'ENTREGADO' }, { trabajo_id: 11, cantidad: 1, situacion: 'TERMINADO' }], { 11: 2 }) })
      await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
      const [, p2] = paradas()
      expect(within(p2).getByText('Entrega registrada (1 de 2)')).toBeInTheDocument()
      expect(within(p2).getByRole('link', { name: 'Registrar más' })).toHaveAttribute('href', '/trabajos/11/entrega?parada=52')
    })
  })

  it('#236: parada sin trabajo enlazado y un solo trabajo abierto del plan → botón a ese trabajo (no al cerrado)', async () => {
    montar()                                                   // la parada 51 no tiene trabajo_id; el 19 del plan está cerrado
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const [p1] = paradas()
    expect(within(p1).getByRole('link', { name: 'Registrar recogida' })).toHaveAttribute('href', '/trabajos/21/recogida?parada=51')
  })

  it('#236: varios trabajos abiertos del plan → no elige solo: un botón por trabajo y aviso', async () => {
    const tablas = tablasRuta()
    tablas.trabajos.push({ id: 22, plan_id: '9001-01-01', tipo: 'REPARACION', estado: 'ABIERTO' })
    montar({ tablas })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const [p1] = paradas()
    expect(within(p1).queryByRole('link', { name: 'Registrar recogida' })).toBeNull()
    expect(within(p1).getByText('Hay 2 trabajos abiertos de este plan: elige el correcto.')).toBeInTheDocument()
    expect(within(p1).getByRole('link', { name: 'Registrar recogida · trabajo 21 (mantenimiento)' })).toHaveAttribute('href', '/trabajos/21/recogida?parada=51')
    expect(within(p1).getByRole('link', { name: 'Registrar recogida · trabajo 22 (reparación)' })).toHaveAttribute('href', '/trabajos/22/recogida?parada=51')
  })

  it('#236: sin trabajo abierto del plan → aviso y ningún botón', async () => {
    const tablas = tablasRuta()
    tablas.trabajos = tablas.trabajos.filter((t) => t.plan_id !== '9001-01-01')
    montar({ tablas })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const [p1] = paradas()
    expect(within(p1).queryByRole('link', { name: /Registrar/ })).toBeNull()
    expect(within(p1).getByText('No hay ningún trabajo abierto de este plan para ti: avisa a la oficina.')).toBeInTheDocument()
  })

  it('#236 (22/12): trabajo enlazado ya cerrado sin recoger → «ya no hace falta», no lleva a él aunque haya otro abierto del plan', async () => {
    const tablas = tablasRuta()
    tablas.paradas.find((p) => p.id === 51)!.trabajo_id = 19   // cerrado
    montar({ tablas })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const [p1] = paradas()
    expect(within(p1).queryByRole('link', { name: /Registrar/ })).toBeNull()
    expect(within(p1).getByText('Ya no hace falta esta parada: el trabajo T-00019 se cerró')).toBeInTheDocument()
    expect(within(p1).queryByText(/ya no está abierto o no es tuyo/)).toBeNull()
  })

  it('#236: sin cobertura, la copia guardada conserva el trabajo resuelto por plan', async () => {
    montar()
    await screen.findByText('2 paradas (y 1 aplazada)')
    document.body.innerHTML = ''
    montar({ errorTabla: 'Failed to fetch' })
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Sin conexión: es la ruta guardada'))
    expect(within(paradas()[0]).getByRole('link', { name: 'Registrar recogida' })).toHaveAttribute('href', '/trabajos/21/recogida?parada=51')
  })

  it('salida cerrada: no ofrece registrar recogida ni entrega aunque haya trabajo abierto del plan', async () => {
    const tablas = tablasRuta()
    tablas.salidas.find((s) => s.id === 5)!.estado = 'CERRADA'
    montar({ tablas })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const [p1, p2] = paradas()
    expect(within(p1).queryByRole('link', { name: /Registrar/ })).toBeNull()
    expect(within(p2).queryByRole('link', { name: /Registrar/ })).toBeNull()
    expect(within(p1).getByText('Salida cerrada: no hay nada que registrar aquí.')).toBeInTheDocument()
  })

  it('#245: parada de mantenimiento en el centro → «Registrar mantenimiento» a su pantalla, con la parada', async () => {
    const tablas = tablasRuta()
    tablas.paradas.find((p) => p.id === 53)!.confirmacion = 'CONFIRMADA'
    tablas.trabajos.push({ id: 31, plan_id: '9001-03-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO' })
    montar({ tablas })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    expect(within(paradas()[2]).getByRole('link', { name: 'Registrar mantenimiento' })).toHaveAttribute('href', '/trabajos/31/centro?parada=53')
  })

  it('#235: sin migración, la ruta conserva la recogida pero no ofrece la acción nueva', async () => {
    montar({ paradasSinMotivo: true })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    expect(within(paradas()[0]).getByRole('link', { name: 'Registrar recogida' })).toBeVisible()
    expect(screen.queryByRole('button', { name: /Posponer parada/ })).toBeNull()
  })

  it('#235: si el servidor rechaza posponer, vuelve el enlace y se muestra el error', async () => {
    const almacen = new AlmacenMemoria()
    const f = clienteFalso({ sesionInicial: true, perfil: tecnico, tablas: tablasRuta(), rpc: async () => ({
      data: null, error: { code: 'P0001', message: 'Parada no disponible' }, status: 400,
    }) })
    render(<MemoryRouter initialEntries={['/ruta?fecha=2026-12-02']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    await userEvent.click(within(paradas()[0]).getByRole('button', { name: 'Posponer parada 1' }))
    const form = screen.getByRole('form', { name: 'Posponer parada 1' })
    await userEvent.click(within(form).getByRole('radio', { name: 'Centro cerrado' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Posponer' }))
    expect(await within(paradas()[0]).findByText(/No se aplicó/)).toBeVisible()
    expect(within(paradas()[0]).getByRole('link', { name: 'Registrar recogida' })).toBeVisible()
  })

  it('#235: posponer una parada con motivo y notas: entra en la cola (también sin conexión) y no se ofrece otra vez', async () => {
    const almacen = new AlmacenMemoria()
    const f = clienteFalso({ sesionInicial: true, perfil: tecnico, tablas: tablasRuta(), rpc: async () => ({ data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }) })
    render(<MemoryRouter initialEntries={['/ruta?fecha=2026-12-02']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const u = userEvent.setup()
    await u.click(within(paradas()[0]).getByRole('button', { name: 'Posponer parada 1' }))
    const form = screen.getByRole('form', { name: 'Posponer parada 1' })
    expect(within(form).getByRole('button', { name: 'Posponer' })).toBeDisabled()          // sin motivo
    await u.click(within(form).getByRole('radio', { name: 'Otro motivo' }))
    expect(within(form).getByRole('button', { name: 'Posponer' })).toBeDisabled()          // «Otro» sin nota
    await u.click(within(form).getByRole('radio', { name: 'Centro cerrado' }))
    await u.type(within(form).getByLabelText(/Notas/), 'Vacaciones ficticias')
    await u.click(within(form).getByRole('button', { name: 'Posponer' }))
    await waitFor(async () => expect((await almacen.todas()).map((a) => [a.operacion, a.args, a.estado])).toEqual([
      ['parada_posponer', { parada_id: 51, motivo: 'CENTRO_CERRADO', notas: 'Vacaciones ficticias' }, 'PENDIENTE']]))
    // La pospuesta baja a las aplazadas, tras las que se hacen hoy.
    expect(await within(paradas()[1]).findByText(/Pospuesta/)).toBeInTheDocument()
    expect(within(paradas()[1]).queryByRole('link', { name: 'Registrar recogida' })).toBeNull()
    expect(within(paradas()[0]).getByRole('link', { name: 'Registrar entrega' })).toBeVisible()
    expect(within(paradas()[1]).queryByRole('button', { name: /Posponer parada/ })).toBeNull()
  })

  it('#235: una parada aplazada muestra el motivo y no ofrece posponer; en una salida cerrada tampoco', async () => {
    const tablas = tablasRuta()
    Object.assign(tablas.paradas.find((p) => p.id === 53)!, { aplazada_motivo: 'CLIENTE_SOLICITA', aplazada_notas: 'Nota ficticia' })
    montar({ tablas })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    expect(paradas()[2]).toHaveTextContent('Pospuesta: El cliente pide posponer · Nota ficticia')
    expect(within(paradas()[2]).queryByRole('button', { name: /Posponer/ })).toBeNull()
    document.body.innerHTML = ''
    const t2 = tablasRuta()
    t2.salidas.find((s) => s.id === 5)!.estado = 'CERRADA'
    montar({ tablas: t2 })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    expect(screen.queryByRole('button', { name: /Posponer/ })).toBeNull()
  })

  it('sin salida ese día', async () => {
    montar({}, '/ruta?fecha=2026-12-10')
    expect(await screen.findByText('No tienes salida para este día.')).toBeInTheDocument()
  })

  it('sin cobertura muestra la última ruta guardada de ese día y lo dice', async () => {
    const f1 = montar()
    await screen.findByText('2 paradas (y 1 aplazada)')
    f1.from.mockClear()
    document.body.innerHTML = ''
    montar({ errorTabla: 'Failed to fetch' })
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Sin conexión: es la ruta guardada'))
    expect(paradas()).toHaveLength(3)
  })

  it('sin cobertura y sin copia de ese día: error y reintentar', async () => {
    localStorage.clear()
    montar({ errorTabla: 'Failed to fetch' }, '/ruta?fecha=2026-12-04')
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('No se ha podido leer la ruta'))
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })

  it('al reabrir la app sin cobertura se ve la ruta guardada (sin cerrar la sesión)', async () => {
    montar()                                                     // con red: guarda perfil y ruta
    await screen.findByText('2 paradas (y 1 aplazada)')
    document.body.innerHTML = ''
    const f = montar({ sinRed: true })                           // se reabre en modo avión
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Sin conexión: es la ruta guardada'))
    expect(paradas()).toHaveLength(3)
    expect(f.auth.signOut).not.toHaveBeenCalled()
  })

  it('sin cobertura y sin perfil comprobado antes: pide esperar, sin cerrar la sesión', async () => {
    const f = montar({ sinRed: true })
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(MENSAJES.sinConexion))
    expect(f.auth.signOut).not.toHaveBeenCalled()
  })

  it('al volver la red se comprueba de nuevo la cuenta: si ya no tiene acceso, sale', async () => {
    localStorage.setItem('ko-mto-perfil', JSON.stringify({ id: '00000000-0000-4000-8000-000000000001', nombre: 'Técnico ficticio', rol: 'tecnico' }))
    // El mismo objeto de opciones lo usa el cliente falso: cambiar sinRed simula que vuelve la red.
    const opciones = { sesionInicial: true, tablas: tablasRuta(), sinRed: true, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: false } }
    const f = clienteFalso(opciones)
    render(<MemoryRouter initialEntries={['/ruta?fecha=2026-12-02']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
    expect(await screen.findByRole('link', { name: 'Ruta' })).toBeInTheDocument()   // dentro con el perfil guardado
    opciones.sinRed = false
    act(() => { window.dispatchEvent(new Event('online')) })
    expect(await screen.findByText(MENSAJES.sinPerfil)).toBeInTheDocument()
    expect(f.auth.signOut).toHaveBeenCalled()
    expect(localStorage.getItem('ko-mto-perfil')).toBeNull()
  })

  it('una actualización que llega después de cerrar sesión no vuelve a guardar la ruta en el móvil', async () => {
    const f = montar()
    await screen.findByText('2 paradas (y 1 aplazada)')
    let soltar: () => void = () => {}
    const espera = new Promise<void>((ok) => { soltar = ok })
    const tablas = tablasRuta()
    f.from.mockImplementation(((t: string) => {
      const q = consultaFalsa((tablas as Record<string, Record<string, unknown>[]>)[t] ?? [])
      const then = q.then.bind(q)
      q.then = ((ok, mal) => espera.then(() => then(ok, mal))) as typeof q.then
      return q
    }) as never)
    const u = userEvent.setup()
    await u.click(screen.getByRole('button', { name: 'Actualizar' }))         // (el de la cabecera) se queda esperando
    // 21/12 (encargo 3A): en el móvil del técnico, «Cerrar sesión» está solo dentro de «Más».
    await u.click(within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('link', { name: 'Más' }))
    await u.click(await screen.findByRole('button', { name: 'Cerrar sesión' }))
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument()
    expect(localStorage.getItem('ko-mto-ruta')).toBeNull()
    await act(async () => { soltar(); await espera; await new Promise((r) => setTimeout(r, 0)) })
    expect(localStorage.getItem('ko-mto-ruta')).toBeNull()                     // la respuesta tardía se ignora
  })

  it('23/12: el técnico entra en «Mis trabajos» (no en su ruta), con «Trabajos» marcada en la barra', async () => {
    montar({}, '/')
    expect(await screen.findByRole('heading', { name: 'Mis trabajos' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /^Ruta del / })).toBeNull()
    expect(screen.getByRole('link', { name: 'Trabajos' })).toHaveClass('active')
    expect(screen.getByRole('link', { name: 'Ruta' })).not.toHaveClass('active')
  })

  it('la oficina no ve la pantalla del técnico', async () => {
    montar({ perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    expect(await screen.findByRole('heading', { name: 'Solo para el técnico' })).toBeInTheDocument()
  })

  it('administración elige el técnico y ve su ruta (trabajo de campo)', async () => {
    const OTRO = '00000000-0000-4000-8000-0000000000ff'
    const usuarios = [
      { id: OTRO, nombre: 'Ana técnica ficticia', rol: 'tecnico', activo: true },
      { id: TECNICO, nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
    ]
    montar({ perfil: { nombre: 'Administración ficticia', rol: 'administracion', activo: true },
      tablas: { ...tablasRuta(), usuarios } }, `/ruta?fecha=2026-12-02&tecnico=${TECNICO}`)
    expect(await screen.findByText('Ruta de Técnico ficticio')).toBeInTheDocument()
    expect(paradas()).toHaveLength(3)
    await userEvent.selectOptions(screen.getByLabelText('Técnico'), OTRO)
    expect(await screen.findByText('Ruta de Ana técnica ficticia')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryAllByRole('listitem').filter((li) => li.classList.contains('parada'))).toHaveLength(0))
  })

  it('dónde están los equipos y planos vigentes del centro (#153)', async () => {
    const tablas = tablasRuta()
    const ps = tablas.paradas as { id: number; planes: { centros: Record<string, unknown> } }[]
    ps.find((p) => p.id === 52)!.planes.centros.ubicacion_equipos = 'Sótano, sala de máquinas'
    const conPlanos = { ...tablas, centros_planos: [
      { id: '00000000-0000-4000-8000-0000000000c1', centro_id: 2, nombre: 'Planta ficticia', posicion: 1,
        creado_en: '2026-12-01T10:00:00Z', activado_en: '2026-12-01T10:05:00Z', retirado_en: null },
      { id: '00000000-0000-4000-8000-0000000000c2', centro_id: 2, nombre: 'Retirado', posicion: 2,
        creado_en: '2026-12-01T10:00:00Z', activado_en: '2026-12-01T10:05:00Z', retirado_en: '2026-12-02T10:00:00Z' },
    ] }
    montar({ tablas: conPlanos })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const [, p2] = paradas()
    expect(p2).toHaveTextContent('Dónde están los equipos: Sótano, sala de máquinas')
    const planos = await within(p2).findByLabelText('Planos de la parada 2')
    expect(within(planos).getByRole('button', { name: 'Ver plano Planta ficticia' })).toBeInTheDocument()
    expect(within(planos).queryByText(/Retirado/)).toBeNull()
  })
})

describe('Horario y comentarios del centro en la ruta (#188)', () => {
  it('el técnico ve el horario y el comentario para el técnico, y nunca el de administración', async () => {
    const tablas = tablasRuta()
    const ps = tablas.paradas as { id: number; planes: { centros: Record<string, unknown> } }[]
    Object.assign(ps.find((p) => p.id === 52)!.planes.centros, { horario: 'L-V 8:00-14:00', comentario_tecnico: 'Llamar al llegar',
      comentario_administracion: 'SECRETO ADMINISTRACION' })
    const conNotas = { ...tablas, centros_notas_oficina: [{ centro_id: 2, comentario_administracion: 'SECRETO ADMINISTRACION' }] }
    montar({ tablas: conNotas })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const [p1, p2] = paradas()
    expect(p2).toHaveTextContent('Horario: L-V 8:00-14:00')
    expect(p2).toHaveTextContent('Comentario: Llamar al llegar')
    expect(p1).not.toHaveTextContent('Horario:')
    expect(document.body).not.toHaveTextContent('SECRETO ADMINISTRACION')
  })
})

describe('Ruta del día al cambiar de cuenta', () => {
  it('con la carga del otro técnico pendiente, no queda a la vista la ruta anterior', async () => {
    const A = '00000000-0000-4000-8000-000000000001'
    const B = '00000000-0000-4000-8000-000000000002'
    const f = clienteFalso({ sesionInicial: true, perfil: tecnico, tablas: tablasRuta() })
    // Las lecturas de B se quedan esperando (consulta lenta).
    let retener = false
    const original = f.from.getMockImplementation()!
    f.from.mockImplementation((t: string) => {
      const q = original(t)
      if (!retener) return q
      const then = q.then.bind(q)
      q.then = ((ok, mal) => new Promise<void>(() => {}).then(() => then(ok, mal))) as typeof q.then
      return q
    })
    const cliente = f.cliente
    const { rerender } = render(
      <MemoryRouter initialEntries={['/ruta?fecha=2026-12-02']}><RutaDia cliente={cliente} usuarioId={A} /></MemoryRouter>)
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    expect(paradas()).toHaveLength(3)

    retener = true
    rerender(<MemoryRouter initialEntries={['/ruta?fecha=2026-12-02']}><RutaDia cliente={cliente} usuarioId={B} /></MemoryRouter>)
    expect(screen.getByText('Cargando la ruta…')).toBeInTheDocument()
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
    expect(screen.queryByText(/Calle Corregida 1/)).toBeNull()
  })
})

/** Texto de las páginas de un PDF: se descomprimen los flujos y se juntan los (…) Tj. */
async function textoPdf(b: Blob): Promise<string> {
  const bytes = Buffer.from(await b.arrayBuffer())
  const crudo = bytes.toString('latin1')
  const partes: string[] = []
  const re = /stream\r?\n/g
  let m: RegExpExecArray | null
  while ((m = re.exec(crudo))) {
    const fin = crudo.indexOf('endstream', m.index)
    try { partes.push(inflateSync(bytes.subarray(m.index + m[0].length, fin)).toString('latin1')) } catch { /* no comprimido */ }
  }
  return [...partes.join('\n').matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)].map((x) => x[1].replace(/\\(.)/g, '$1')).join('\n')
}

describe('Hoja de ruta en PDF (#48)', () => {
  afterEach(() => { vi.restoreAllMocks() })
  // Decisión de administración del 23/12: el técnico ya no tiene el botón en su Ruta del día del móvil. Solo lo conserva la vista
  // de administración (RutaDeTecnico), que es la que se monta aquí para probar el PDF.
  const admin = { nombre: 'Administración ficticia', rol: 'administracion', activo: true }
  const conTecnicos = (t: ReturnType<typeof tablasRuta> = tablasRuta()) => ({ ...t, usuarios: [{ id: TECNICO, nombre: 'Técnico ficticio', rol: 'tecnico', activo: true }] })
  function montarAdmin(opciones: Parameters<typeof clienteFalso>[0] = {}, ruta = '/ruta?fecha=2026-12-02', almacen?: AlmacenMemoria) {
    const f = clienteFalso({ sesionInicial: true, perfil: admin, tablas: conTecnicos(), ...opciones })
    render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    return f
  }

  it('el técnico ya no tiene «Hoja de ruta para imprimir» en su Ruta del día (decisión del 23/12)', async () => {
    montar()
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    expect(paradas()).toHaveLength(3)
    expect(screen.queryByRole('button', { name: /Hoja de ruta/ })).toBeNull()
    expect(screen.queryByText(/hoja de ruta/i)).toBeNull()
  })
  function espiarDescarga() {
    const descargas: { nombre: string; blob: Blob }[] = []
    let ultimo: Blob | null = null
    Object.assign(URL, { createObjectURL: (b: Blob) => { ultimo = b; return 'blob:ficticio' }, revokeObjectURL: () => {} })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      descargas.push({ nombre: this.download, blob: ultimo! })
    })
    return descargas
  }

  it('administración (Ruta del técnico) sí la conserva: se descarga el PDF con su fecha', async () => {
    const descargas = espiarDescarga()
    montarAdmin()
    await userEvent.click(await screen.findByRole('button', { name: 'Hoja de ruta para imprimir' }))
    await vi.waitFor(() => expect(descargas).toHaveLength(1))
    expect(descargas[0].nombre).toBe('hoja-de-ruta-2026-12-02.pdf')
    expect(descargas[0].blob.type).toBe('application/pdf')
    expect(screen.getByRole('button', { name: 'Hoja de ruta para imprimir' })).toBeEnabled()
  })

  it('una parada pospuesta en el móvil (aún sin enviar) sale en la hoja como aplazada, al final y sin número, igual que en la pantalla', async () => {
    const descargas = espiarDescarga()
    const almacen = new AlmacenMemoria()
    montarAdmin({ rpc: async () => ({ data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }) }, undefined, almacen)
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const u = userEvent.setup()
    await u.click(within(paradas()[0]).getByRole('button', { name: 'Posponer parada 1' }))
    const form = screen.getByRole('form', { name: 'Posponer parada 1' })
    await u.click(within(form).getByRole('radio', { name: 'Centro cerrado' }))
    await u.click(within(form).getByRole('button', { name: 'Posponer' }))
    await waitFor(async () => expect((await almacen.todas()).map((a) => [a.operacion, a.estado])).toEqual([['parada_posponer', 'PENDIENTE']]))
    expect(await within(paradas()[1]).findByText(/Pospuesta/)).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Hoja de ruta para imprimir' }))
    await vi.waitFor(() => expect(descargas).toHaveLength(1))
    const texto = await textoPdf(descargas[0].blob)
    expect(texto).toContain('1.  12:30  Entrega')
    expect(texto).toContain('-  09:00  Recogida (aplazada)')
    expect(texto).not.toContain('1.  09:00  Recogida')
    expect(texto).toContain('APLAZADA: NO IR')
  })

  it('también sin cobertura, con la ruta guardada', async () => {
    montarAdmin()
    await screen.findByText('2 paradas (y 1 aplazada)')
    document.body.innerHTML = ''
    const descargas = espiarDescarga()
    montarAdmin({ errorTabla: 'Failed to fetch' })
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Sin conexión: es la ruta guardada'))
    await userEvent.click(screen.getByRole('button', { name: 'Hoja de ruta para imprimir' }))
    await vi.waitFor(() => expect(descargas).toHaveLength(1))
  })

  it('sin salida ese día no se ofrece (tampoco a administración)', async () => {
    montarAdmin({}, '/ruta?fecha=2026-12-10')
    await screen.findByText(/salida para este día/)
    expect(screen.queryByRole('button', { name: 'Hoja de ruta para imprimir' })).toBeNull()
  })

  it('móvil del centro (#170): «Llamar al móvil» junto al fijo, o «Llamar» si no hay fijo', async () => {
    const tablas = tablasRuta()
    const ps = tablas.paradas as { id: number; planes: { centros: Record<string, unknown> } }[]
    ps.find((p) => p.id === 52)!.planes.centros.telefono_movil = '000 000 102'
    ps.find((p) => p.id === 51)!.planes.centros.telefono_movil = '000 000 101'   // esta no tiene fijo
    montar({ tablas })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const [p1, p2] = paradas()
    expect(within(p1).getByRole('link', { name: 'Llamar' })).toHaveAttribute('href', 'tel:000000101')
    expect(within(p1).queryByRole('link', { name: 'Llamar al móvil' })).toBeNull()
    expect(within(p2).getByRole('link', { name: 'Llamar' })).toHaveAttribute('href', 'tel:000000002')
    expect(within(p2).getByRole('link', { name: 'Llamar al móvil' })).toHaveAttribute('href', 'tel:000000102')
  })

  it('selector de día: anterior, siguiente, Hoy y calendario cambian la fecha de la ruta', async () => {
    const { default: userEvent } = await import('@testing-library/user-event')
    montar()
    const sel = await screen.findByRole('group', { name: 'Día de la ruta' })
    const u = userEvent.setup()
    expect((within(sel).getByLabelText('Fecha de la ruta') as HTMLInputElement).value).toBe('2026-12-02')
    await u.click(within(sel).getByRole('button', { name: /Día siguiente/ }))
    await waitFor(() => expect((screen.getByLabelText('Fecha de la ruta') as HTMLInputElement).value).toBe('2026-12-03'))
    await u.click(screen.getByRole('button', { name: /Día anterior/ }))
    await u.click(screen.getByRole('button', { name: /Día anterior/ }))
    await waitFor(() => expect((screen.getByLabelText('Fecha de la ruta') as HTMLInputElement).value).toBe('2026-12-01'))
    await u.click(screen.getByRole('button', { name: 'Hoy' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Hoy' })).toBeNull())
  })
})

// Encargo de pantallas del 20/12 (maqueta «Móvil · Ruta de hoy»): avance, «Siguiente» y «Hecha». Solo aspecto.
describe('Ruta del día · aspecto del móvil (20/12)', () => {
  const F = '2099-01-05'
  const conHecha = () => {
    const tablas = tablasRuta(F) as ReturnType<typeof tablasRuta> & Record<string, unknown[]>
    tablas.paradas.find((p) => p.id === 51)!.trabajo_id = 21 as never
    tablas.trabajo_equipos = [{ id: 900, anulado: false, trabajo_id: 21, cantidad: 3, situacion: 'EN_TALLER' }]
    tablas.v_trabajos_progreso = [{ trabajo_id: 21, alcance_vigente: 3 }]
    return tablas
  }

  it('dice cuántas paradas están hechas y marca la siguiente (la primera sin hacer); la aplazada no cuenta', async () => {
    montar({ tablas: conHecha() }, `/ruta?fecha=${F}`)
    await screen.findByRole('heading', { name: 'Ruta del 05/01/2099' })
    expect(screen.getByText('1 de 2 hechas')).toBeInTheDocument()
    const [p1, p2, p3] = paradas()
    expect(p1).toHaveClass('hecha')
    expect(within(p1).getByText('Hecha')).toBeInTheDocument()
    expect(within(p1).getByRole('link', { name: 'Ver o corregir' })).toBeInTheDocument()   // lo hecho se puede seguir corrigiendo
    expect(p2).toHaveClass('siguiente')
    expect(within(p2).getByText('Siguiente')).toBeInTheDocument()
    expect(within(p2).getByRole('link', { name: 'Registrar entrega' })).toBeInTheDocument()
    expect(p3).not.toHaveClass('siguiente')
    expect(paradas().filter((li) => li.classList.contains('siguiente'))).toHaveLength(1)
  })

  it('en un día pasado no hay «siguiente»', async () => {
    montar({ tablas: { ...conHecha(), salidas: conHecha().salidas.map((s) => ({ ...s, fecha: '2026-12-02' })) } })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    expect(paradas().filter((li) => li.classList.contains('siguiente'))).toHaveLength(0)
    expect(screen.queryByText('Siguiente')).toBeNull()
  })
})

// #540 · P1 de Codex sobre 51e5dec: la urgencia sale también cuando la parada no lleva trabajo_id y el trabajo se resuelve
// por el plan (`trabajoDeParada`), igual que los botones de recogida, entrega y mantenimiento. Datos ficticios 9001.
describe('#540 · urgencia en la Ruta del día', () => {
  const CATALOGO = [
    { codigo: 'URGENTE', nombre: 'Urgente', orden: 1, admite_caducidad: true },
    { codigo: 'ALTA', nombre: 'Alta', orden: 2, admite_caducidad: true },
    { codigo: 'NORMAL', nombre: 'Normal', orden: 3, admite_caducidad: false },
  ]
  /** Ruta ficticia con urgencias: `niveles` por id de trabajo (el resto, Normal). */
  const conUrgencias = (niveles: Record<number, string>, extra: { id: number; plan_id: string; tipo: string; estado: string }[] = []) => {
    const t = tablasRuta()
    t.trabajos.push(...extra)
    return { ...t, trabajo_urgencias: CATALOGO,
      trabajos: t.trabajos.map((x) => ({ ...x, urgencia: niveles[x.id] ?? 'NORMAL', urgencia_hasta: null })) }
  }

  it('sin trabajo_id en la parada, el único trabajo abierto del plan urgente marca la parada', async () => {
    // Parada 51 (recogida, trabajo_id null): su plan 9001-01-01 tiene abierto solo el trabajo 21.
    montar({ tablas: conUrgencias({ 21: 'URGENTE' }) })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const [p51, p52] = paradas()
    await waitFor(() => expect(p51).toHaveClass('con-urgencia', 'urgente'))
    expect(within(p51).getByText('Urgente')).toHaveClass('marca-urgencia', 'urgente')
    expect(within(p51).getByRole('link', { name: 'Registrar recogida' })).toHaveAttribute('href', '/trabajos/21/recogida?parada=51')
    // La parada con su trabajo enlazado (11, Normal) no se marca.
    expect(p52).not.toHaveClass('con-urgencia')
    expect(within(p52).queryByText('Urgente')).toBeNull()
  })

  it('con varios trabajos posibles, la parada es urgente si alguno lo es (y sale la marca más alta)', async () => {
    montar({ tablas: conUrgencias({ 22: 'URGENTE', 21: 'ALTA' }, [{ id: 22, plan_id: '9001-01-01', tipo: 'INC', estado: 'ABIERTO' }]) })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const p51 = paradas()[0]
    await waitFor(() => expect(p51).toHaveClass('con-urgencia', 'urgente'))
    expect(within(p51).getByText('Urgente')).toBeInTheDocument()
    expect(within(p51).queryByText(/^Alta/)).toBeNull()
    expect(within(p51).getByRole('group', { name: /Elegir trabajo/ })).toBeInTheDocument()
  })

  it('con varios trabajos y solo uno en Alta, la parada sale en Alta', async () => {
    montar({ tablas: conUrgencias({ 22: 'ALTA' }, [{ id: 22, plan_id: '9001-01-01', tipo: 'INC', estado: 'ABIERTO' }]) })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const p51 = paradas()[0]
    await waitFor(() => expect(p51).toHaveClass('con-urgencia', 'alta'))
    expect(within(p51).getByText('Alta')).toBeInTheDocument()
  })

  it('el trabajo enlazado sigue marcándose; si todos son Normal, no hay marca', async () => {
    montar({ tablas: conUrgencias({ 11: 'URGENTE' }) })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const [p51, p52] = paradas()
    await waitFor(() => expect(p52).toHaveClass('con-urgencia', 'urgente'))
    expect(within(p52).getByText('Urgente')).toBeInTheDocument()
    expect(p51).not.toHaveClass('con-urgencia')
    expect(within(p51).queryByText('Urgente')).toBeNull()
  })
})
