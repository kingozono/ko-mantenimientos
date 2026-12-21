// Ruta de una salida con Google (#47): plan 9001 y direcciones inventadas.
import { afterEach, describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { parada, tablasRutaSalida } from '../pruebas/rutaSalidaFicticia'
import { textoDistancia, textoDuracion } from '../lib/rutaSalida'
import { enlacesMaps } from '../lib/rutaGoogle'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const TALLER = 'Calle Taller Ficticia 9, 00009 Municipio ficticio'
type Funcion = NonNullable<Parameters<typeof clienteFalso>[0]>['funciones']

function montar(opciones: { tablas?: ReturnType<typeof tablasRutaSalida>; funciones?: Funcion; rol?: string; ruta?: string } = {}) {
  const tablas = opciones.tablas ?? tablasRutaSalida()
  const f = clienteFalso({ sesionInicial: true, tablas, funciones: opciones.funciones,
    perfil: { nombre: 'Persona ficticia', rol: opciones.rol ?? 'oficina', activo: true } })
  render(<MemoryRouter initialEntries={[opciones.ruta ?? '/salidas/7/ruta']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return { f, tablas }
}
async function pedir(origen = TALLER) {
  const campo = await screen.findByLabelText('Salida desde')
  await userEvent.clear(campo)
  await userEvent.type(campo, origen)
  await userEvent.click(screen.getByRole('button', { name: /^Ordenar \d+ parada/ }))
}
const nombres = (lista: HTMLElement) => within(lista).getAllByRole('listitem').map((li) => li.querySelector('strong')?.textContent)

afterEach(() => localStorage.clear())

describe('Ruta con Google', () => {
  it('con Google: orden, tiempo y km; a la función solo van id y direcciones', async () => {
    const { f } = montar({ funciones: async (_n, o) => ({ data: { origen: 'GOOGLE', orden: ['3', '1', '2'], duracion_segundos: 5100, distancia_metros: 63240,
      enlaces_maps: enlacesMaps(o.body as never, ['3', '1', '2']) }, error: null }) })
    await pedir()
    const lista = await screen.findByRole('list', { name: 'Orden de Google' })
    expect(screen.getByRole('heading', { name: 'Orden calculado por Google' })).toBeInTheDocument()
    expect(nombres(lista)).toEqual(['Cliente ficticio 9001 · Centro ficticio 03', 'Cliente ficticio 9001 · Centro ficticio 01', 'Cliente ficticio 9001 · Centro ficticio 02'])
    expect(screen.getByText('Tiempo conduciendo: 1 h 25 min · Distancia: 63,2 km')).toBeInTheDocument()
    const maps = screen.getByRole('link', { name: 'Abrir en Google Maps' })
    expect(new URL(maps.getAttribute('href')!).searchParams.get('waypoints')).toBe(
      ['Calle Ficticia 3, 00003 Municipio ficticio, Provincia ficticia', 'Calle Ficticia 1, 00001 Municipio ficticio, Provincia ficticia',
        'Calle Ficticia 2, 00002 Municipio ficticio, Provincia ficticia'].join('|'))
    expect(f.functions.invoke).toHaveBeenCalledTimes(1)
    const [nombre, { body }] = f.functions.invoke.mock.calls[0] as [string, { body: Record<string, unknown> }]
    expect(nombre).toBe('ruta-optimizar')
    expect(body).toEqual({ origen: TALLER, paradas: [
      { id: '1', direccion: 'Calle Ficticia 1, 00001 Municipio ficticio, Provincia ficticia' },
      { id: '2', direccion: 'Calle Ficticia 2, 00002 Municipio ficticio, Provincia ficticia' },
      { id: '3', direccion: 'Calle Ficticia 3, 00003 Municipio ficticio, Provincia ficticia' }] })
    expect(JSON.stringify(body)).not.toMatch(/Nota interna|Cliente ficticio|9001-/)
    expect(screen.getByRole('link', { name: 'Preparar pedidos de esta salida (3)' })).toHaveAttribute('href',
      `/pedidos/preparar?planes=${encodeURIComponent('9001-01-01,9001-02-01,9001-03-01')}`)
    // PC-R: una dirección cambiada vale solo para esta salida; no se recuerda.
    expect(localStorage.getItem('ko-mto-ruta-origen')).toBeNull()
  })

  it('sin Google: aviso con el motivo, orden de la salida y «Abrir en Google Maps»; nunca como resultado de Google', async () => {
    montar({ funciones: async () => ({ data: { origen: 'SIN_GOOGLE', motivo: 'Cuota mensual de Google agotada: orden manual', orden: ['1', '2', '3'],
      enlaces_maps: ['https://www.google.com/maps/dir/?api=1&origin=x&destination=x&waypoints=a%7Cb%7Cc&travelmode=driving'] }, error: null }) })
    await pedir()
    expect(await screen.findByRole('status')).toHaveTextContent('Sin Google. Cuota mensual de Google agotada: orden manual. Esto NO es un orden calculado por Google.')
    expect(screen.queryByRole('heading', { name: 'Orden calculado por Google' })).toBeNull()
    expect(screen.queryByText(/Tiempo conduciendo|Distancia/)).toBeNull()
    expect(nombres(screen.getByRole('list', { name: 'Orden de la salida' }))).toEqual([
      'Cliente ficticio 9001 · Centro ficticio 01', 'Cliente ficticio 9001 · Centro ficticio 02', 'Cliente ficticio 9001 · Centro ficticio 03'])
    expect(screen.getByRole('link', { name: 'Abrir en Google Maps' })).toHaveAttribute('href', expect.stringContaining('waypoints=a%7Cb%7Cc'))
  })

  it('más de 3 paradas: un botón por tramo («Tramo 1», «Tramo 2»…), cada uno empieza donde acabó el anterior', async () => {
    const t = tablasRutaSalida(7)
    let enlaces: string[] = []
    montar({ tablas: t, funciones: async (_n, o) => {
      const orden = ['7', '6', '5', '4', '3', '2', '1']
      enlaces = enlacesMaps(o.body as never, orden)
      return { data: { origen: 'GOOGLE', orden, duracion_segundos: 7200, distancia_metros: 90000, enlaces_maps: enlaces }, error: null }
    } })
    await pedir()
    const t1 = await screen.findByRole('link', { name: /^Tramo 1 \(salida → parada 4\)$/ })
    const t2 = screen.getByRole('link', { name: /^Tramo 2 \(parada 4 → vuelta\)$/ })
    expect(enlaces).toHaveLength(2)
    expect(t1).toHaveAttribute('href', enlaces[0])
    expect(t2).toHaveAttribute('href', enlaces[1])
    // En el tramo 1 van las 3 primeras paradas (de Google) y acaba en la 4.ª, donde empieza el tramo 2.
    const u1 = new URL(enlaces[0]); const u2 = new URL(enlaces[1])
    expect(u1.searchParams.get('origin')).toBe(TALLER)
    expect(u1.searchParams.get('waypoints')!.split('|')).toHaveLength(3)
    expect(u1.searchParams.get('destination')).toBe(u2.searchParams.get('origin'))
    expect(u1.searchParams.get('destination')).toContain('Calle Ficticia 4,')
    expect(u2.searchParams.get('destination')).toBe(TALLER)
    expect(screen.queryByRole('link', { name: 'Abrir en Google Maps' })).toBeNull()
  })

  it('sin Google también por tramos; un enlace que no es de Google Maps no se pone (se calcula aquí)', async () => {
    montar({ tablas: tablasRutaSalida(5), funciones: async () => ({ data: { origen: 'SIN_GOOGLE', motivo: 'No hay clave de Google configurada: orden manual',
      orden: ['1', '2', '3', '4', '5'], enlaces_maps: ['javascript:alert(1)', 'https://ejemplo.invalid/'] }, error: null }) })
    await pedir()
    await screen.findByRole('status')
    const tramos = screen.getAllByRole('link', { name: /^Tramo \d/ })
    expect(tramos).toHaveLength(2)
    for (const a of tramos) expect(a.getAttribute('href')).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?/)
    expect(new URL(tramos[0].getAttribute('href')!).searchParams.get('waypoints')).toBe(
      ['Calle Ficticia 1, 00001 Municipio ficticio, Provincia ficticia', 'Calle Ficticia 2, 00002 Municipio ficticio, Provincia ficticia',
        'Calle Ficticia 3, 00003 Municipio ficticio, Provincia ficticia'].join('|'))
  })

  it('más de 25 paradas: mensaje claro y no se llama a Google', async () => {
    const t = tablasRutaSalida(26)
    const { f } = montar({ tablas: t })
    expect(await screen.findByRole('alert')).toHaveTextContent('Esta salida tiene 26 paradas y Google ordena como mucho 25 por ruta.')
    expect(screen.queryByRole('button', { name: /^Ordenar/ })).toBeNull()
    expect(f.functions.invoke).not.toHaveBeenCalled()
  })

  it('25 paradas sí se pueden pedir; las aplazadas no cuentan ni se envían', async () => {
    const t = tablasRutaSalida(25)
    t.paradas.push(parada(26, 26, { confirmacion: 'APLAZADA' }))
    const { f } = montar({ tablas: t, funciones: async (_n, o) => ({ data: { origen: 'SIN_GOOGLE', motivo: 'x',
      orden: (o.body as { paradas: { id: string }[] }).paradas.map((p) => p.id), enlaces_maps: ['https://www.google.com/maps/dir/?api=1'] }, error: null }) })
    expect(await screen.findByText('Una parada aplazada no entra en la ruta.')).toBeInTheDocument()
    await pedir()
    await screen.findByRole('status')
    const body = (f.functions.invoke.mock.calls[0] as [string, { body: { paradas: { id: string }[] } }])[1].body
    expect(body.paradas).toHaveLength(25)
    expect(body.paradas.map((p) => p.id)).not.toContain('26')
  })

  it('una parada sin dirección válida: se dice cuál y no se pide', async () => {
    const t = tablasRutaSalida()
    ;(t.paradas[1].planes as { centros: Record<string, unknown> }).centros = { id: 2, nombre: 'Centro ficticio 02', direccion: null,
      codigo_postal: null, poblacion: null, provincia: null, clientes: { nombre: 'Cliente ficticio 9001' } }
    const { f } = montar({ tablas: t })
    const a = await screen.findByRole('alert')
    expect(a).toHaveTextContent('Parada 2 (Cliente ficticio 9001 · Centro ficticio 02): La dirección está vacía o es demasiado corta.')
    expect(within(a).getByRole('link', { name: 'Ver la ficha del centro' })).toHaveAttribute('href', '/datos/centros/2')
    expect(f.functions.invoke).not.toHaveBeenCalled()
  })

  it('la corrección de dirección vigente es la que se envía', async () => {
    const t = tablasRutaSalida(1)
    t.correcciones_centro.push({ centro_id: 1, campo: 'direccion', valor: 'Avenida Corregida Ficticia 5', estado: 'VIGENTE' })
    const { f } = montar({ tablas: t, funciones: async () => ({ data: { origen: 'GOOGLE', orden: ['1'], duracion_segundos: 600, distancia_metros: null }, error: null }) })
    await pedir()
    await screen.findByRole('heading', { name: 'Orden calculado por Google' })
    expect(screen.getByText('Tiempo conduciendo: 10 min')).toBeInTheDocument()
    const body = (f.functions.invoke.mock.calls[0] as [string, { body: { paradas: { direccion: string }[] } }])[1].body
    expect(body.paradas[0].direccion).toBe('Avenida Corregida Ficticia 5, 00001 Municipio ficticio, Provincia ficticia')
  })

  it('la dirección de salida tampoco puede llevar teléfono o email; el error del servidor se muestra tal cual', async () => {
    const { f } = montar({ funciones: async () => ({ data: null, error: { name: 'FunctionsHttpError', message: 'Edge Function returned a non-2xx status code',
      context: { status: 403, json: async () => ({ error: 'Solo oficina y administración piden rutas' }) } } }) })
    await pedir('Calle Taller Ficticia 9 persona@example.com')
    expect(await screen.findByRole('alert')).toHaveTextContent('Salida desde: La dirección lleva un e-mail')
    expect(f.functions.invoke).not.toHaveBeenCalled()
    await pedir()
    expect(await screen.findByRole('alert')).toHaveTextContent('Solo oficina y administración piden rutas')
  })

  it('el técnico no entra', async () => {
    montar({ rol: 'tecnico' })
    expect(await screen.findByRole('heading', { name: 'Solo para la oficina' })).toBeInTheDocument()
  })

  it('textos de tiempo y distancia', () => {
    expect(textoDuracion(3600)).toBe('1 h')
    expect(textoDuracion(5100)).toBe('1 h 25 min')
    expect(textoDuracion(null)).toBeNull()
    expect(textoDistancia(63240)).toBe('63,2 km')
    expect(textoDistancia(800)).toBe('0,8 km')
  })
})

describe('PC-R · salida y vuelta por defecto en el taller', () => {
  it('cada salida empieza en la dirección pública del taller; sin «Vuelta a», vuelve al taller', async () => {
    const { DIRECCION_TALLER } = await import('../lib/direccionTaller')
    const { motivoDireccionNoValida } = await import('../lib/rutaGoogle')
    expect(motivoDireccionNoValida(DIRECCION_TALLER)).toBeNull()   // pasa los filtros de teléfono, NIF y e-mail
    localStorage.setItem('ko-mto-ruta-origen', 'Calle Antigua Ficticia 1, 00001 Municipio ficticio')   // lo que recordaba antes
    const { f } = montar({ funciones: async () => ({ data: { origen: 'SIN_GOOGLE', motivo: 'x', orden: ['1', '2', '3'] }, error: null }) })
    expect(await screen.findByLabelText('Salida desde')).toHaveValue(DIRECCION_TALLER)
    expect(screen.getByLabelText('Vuelta a (si no es la misma)')).toHaveValue('')
    expect(screen.getByText('Vacío: vuelve al taller.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Salir desde el taller' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /^Ordenar \d+ parada/ }))
    await screen.findByText(/x/)
    const [, { body }] = f.functions.invoke.mock.calls[0] as [string, { body: Record<string, unknown> }]
    expect(body.origen).toBe(DIRECCION_TALLER)
    expect(body).not.toHaveProperty('destino')
  })

  it('se puede cambiar para esta salida y volver al taller con un clic; no se recuerda para la siguiente', async () => {
    const { DIRECCION_TALLER } = await import('../lib/direccionTaller')
    montar({ funciones: async () => ({ data: { origen: 'SIN_GOOGLE', motivo: 'x', orden: ['1', '2', '3'] }, error: null }) })
    const campo = await screen.findByLabelText('Salida desde')
    await userEvent.clear(campo); await userEvent.type(campo, TALLER)
    expect(screen.getByText('Vacío: vuelve a la dirección de salida.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^Ordenar \d+ parada/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Salir desde el taller' }))
    expect(campo).toHaveValue(DIRECCION_TALLER)
    expect(localStorage.getItem('ko-mto-ruta-origen')).toBeNull()
  })

  it('avisos de dirección: se dice qué parada revisar y por qué; la nota del servidor se enseña', async () => {
    montar({ funciones: async () => ({ data: { origen: 'GOOGLE', orden: ['1', '2', '3'], duracion_segundos: 600, distancia_metros: 1000,
      avisos: [{ id: '2', motivo: 'Google sitúa esta dirección en otro código postal (28111), no en el 28999. Revísala' },
        { id: 'xx', motivo: 'no se enseña' }],
      nota: 'Nota de prueba del servidor' }, error: null }) })
    await pedir()
    const avisos = await screen.findByTestId('avisos-direcciones')
    expect(within(avisos).getByText(/Revisa esta dirección antes de salir/)).toBeInTheDocument()
    expect(within(avisos).getAllByRole('listitem')).toHaveLength(1)
    expect(avisos.textContent).toMatch(/9001-02-01.*otro código postal \(28111\)/)
    expect(screen.getByText('Nota de prueba del servidor.')).toBeInTheDocument()
  })
})
