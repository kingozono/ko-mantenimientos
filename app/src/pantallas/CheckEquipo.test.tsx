// Check del técnico al terminar un equipo (24/12/2026): en Taller y en el centro, sin conexión, repetir el anterior, sin check, base sin la
// migración; el check en la ficha del modelo y lo que ve la oficina. Datos ficticios (9001).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { CheckModelo } from '../componentes/CheckModelo'
import { ChecksHechos } from '../componentes/ChecksHechos'
import { conLaCola, guardarCopiaChecks, leerCopiaChecks, paraEnviar, previaCopia, queFalta, respuestasIniciales, type CheckDeEquipo, type CheckHecho } from '../lib/checks'
import { AlmacenMemoria } from '../lib/cola/almacen'
import type { Anotacion } from '../lib/cola/tipos'
import { clienteFalso } from '../pruebas/clienteFalso'
import { YO, tablasTaller } from '../pruebas/tallerFicticio'
import { AYUDA_CAUSA } from '../lib/coberturas'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
const ok = (data: unknown) => ({ data, error: null, status: 200 })
const linea = (linea_id: number, descripcion: string, mas = {}) => ({ linea_id, articulo_id: linea_id + 100, clase: 'PIEZA' as const, descripcion, obligatorio: true, habitual: 1, anotada: null, ...mas })
const check = (id: number, mas: Partial<CheckDeEquipo> = {}): CheckDeEquipo => ({ trabajo_equipo_id: id, equipo_id: 900 + id, modelo_id: 7, modelo: 'Generador ficticio A', sin_check: null, check_id: 5, version: 2,
  causas: ['DESGASTE', 'CAIDA', 'TRANSPORTE', 'MAL_USO'], otras: [], anterior: null,
  lineas: [linea(1, 'Lámpara ficticia', { habitual: 2 }), linea(2, 'Filtro ficticio', { obligatorio: false }), linea(3, 'Limpieza ficticia', { clase: 'TAREA' })], ...mas })
const sin = (id: number, sin_check: CheckDeEquipo['sin_check']) => check(id, { sin_check, check_id: null, lineas: null })

type Checks = CheckDeEquipo[] | null | 'sin red'
function montar(checks: Checks, almacen = new AlmacenMemoria()) {
  const f = clienteFalso({ sesionInicial: true, tablas: tablasTaller(), perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
    rpc: async (fn: string, a: Record<string, unknown>) => (fn !== 'fn_trabajo_checks_opciones' ? sinRed : checks === 'sin red' ? sinRed
      : checks === null ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 } : ok(checks.filter((c) => (a.p_filas as number[]).includes(c.trabajo_equipo_id)))) })
  render(<MemoryRouter initialEntries={['/taller']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  return { f, almacen }
}
async function terminado(serie: string, trabajo = 61) {
  const t = await screen.findByRole('article', { name: `Trabajo ${trabajo}` })
  const cab = t.querySelector('h2 button') as HTMLElement
  if (cab.getAttribute('aria-expanded') === 'false') await userEvent.click(cab)
  await userEvent.click(within(within(t).getByRole('listitem', { name: new RegExp(serie) })).getByRole('button', { name: 'Terminado' }))
}
const ventana = () => screen.findByRole('dialog', { name: 'Check del equipo' })
const pulsar = async (grupo: string, boton: string) => userEvent.click(within(screen.getByRole('group', { name: grupo })).getByRole('button', { name: boton }))
const terminar = () => userEvent.click(screen.getByRole('button', { name: 'Terminar equipo' }))
const args = async (a: AlmacenMemoria) => (await a.todas()).filter((x) => x.operacion === 'trabajo_equipo_terminar').sort((x, y) => x.orden - y.orden).map((x) => x.args)

beforeEach(() => localStorage.clear())
afterEach(() => { localStorage.clear(); vi.restoreAllMocks() })

describe('Terminado con su check', () => {
  it('no termina hasta contestar lo obligatorio, dice qué falta y lo manda en la misma anotación', async () => {
    const { almacen } = montar([check(1), check(2)])
    await terminado('FIC-0001')
    const v = await ventana()
    expect(v).toHaveTextContent('Generador ficticio A · nº FIC-0001')
    expect(v.textContent).not.toMatch(/€|precio|cargo/i)
    await terminar()
    const falta = screen.getByRole('alert')
    expect(falta).toHaveTextContent('Contesta: Lámpara ficticia.')
    expect(falta).toHaveTextContent('Contesta: Limpieza ficticia.')
    expect(falta).toHaveTextContent('«No he cambiado ninguna pieza»')
    expect(falta).not.toHaveTextContent('Filtro')
    expect(await args(almacen)).toEqual([])
    await pulsar('Lámpara ficticia', 'Cambiada')
    await userEvent.click(screen.getByRole('button', { name: 'Una menos' }))
    await userEvent.selectOptions(screen.getByLabelText('Por qué'), 'TRANSPORTE')
    await pulsar('Limpieza ficticia', 'Hecha')
    expect(screen.getByRole('alert')).toHaveTextContent('quién llevaba el equipo')
    await userEvent.selectOptions(screen.getByLabelText('Quién lo llevaba'), 'AGENCIA')
    await terminar()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(await args(almacen)).toEqual([{ trabajo_equipo_id: 1, fecha: expect.any(String), check: { check_id: 5, ninguna: false, respuestas: [
      { linea_id: 1, respuesta: 'SI', cantidad: 1, causa: 'TRANSPORTE', transporte_por: 'AGENCIA' }, { linea_id: 3, respuesta: 'SI' }] } }])
  })

  it('la causa parte de desgaste; al elegir mal uso evidente sale la misma ayuda que en las piezas cambiadas', async () => {
    const { almacen } = montar([check(1), check(2)])
    await terminado('FIC-0001'); await ventana()
    await pulsar('Lámpara ficticia', 'Cambiada')
    const causa = screen.getByLabelText('Por qué')
    expect(causa).toHaveDisplayValue('Desgaste')
    expect(screen.queryByText(AYUDA_CAUSA.MAL_USO!)).not.toBeInTheDocument()
    await userEvent.selectOptions(causa, 'Mal uso evidente')
    expect(screen.getByText(AYUDA_CAUSA.MAL_USO!)).toBeInTheDocument()
    await pulsar('Limpieza ficticia', 'Hecha')
    await terminar()
    await waitFor(async () => expect(await args(almacen)).toMatchObject([{ check: { respuestas: [{ linea_id: 1, causa: 'MAL_USO' }, { linea_id: 3 }] } }]))
  })

  it('«No he cambiado ninguna pieza» contesta todas; el siguiente igual ofrece repetirlo y lo enseña antes', async () => {
    const { almacen } = montar([check(1), check(2)])
    await terminado('FIC-0001'); await ventana()
    await userEvent.click(screen.getByRole('button', { name: 'No he cambiado ninguna pieza' }))
    await pulsar('Limpieza ficticia', 'Hecha')
    await terminar()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await terminado('FIC-0002')
    const v = await ventana()
    expect(v).toHaveTextContent('Equipo anterior · Generador ficticio A · nº FIC-0001')
    expect(v).toHaveTextContent('Lámpara ficticia: No cambiada')
    await userEvent.click(screen.getByRole('button', { name: 'Poner lo mismo en este' }))
    expect(screen.getByRole('button', { name: 'No he cambiado ninguna pieza' })).toHaveAttribute('aria-pressed', 'true')
    expect(await args(almacen)).toHaveLength(1)          // repetir no guarda: falta «Terminar equipo»
    await terminar()
    await waitFor(async () => expect(await args(almacen)).toHaveLength(2))
    const [a, b] = await args(almacen)
    expect(a.check).toMatchObject({ ninguna: true, respuestas: [{ linea_id: 1, respuesta: 'NO' }, { linea_id: 2, respuesta: 'NO' }, { linea_id: 3, respuesta: 'SI' }] })
    expect(b.check).toEqual({ ...(a.check as object), repetido: true })
  })

  it('cancelar no termina nada', async () => {
    const { almacen } = montar([check(1)])
    await terminado('FIC-0001'); await ventana()
    await pulsar('Lámpara ficticia', 'No cambiada')
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()  // con algo contestado, Esc no lo cierra
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await args(almacen)).toEqual([])
  })

  it('sin conexión, con la copia del móvil, se contesta igual', async () => {
    guardarCopiaChecks(YO, [check(1)], Date.now())
    const { almacen } = montar('sin red')
    await terminado('FIC-0001'); await ventana()
    await pulsar('Lámpara ficticia', 'Cambiada'); await pulsar('Limpieza ficticia', 'No hecha')
    await terminar()
    await waitFor(async () => expect((await args(almacen))[0]?.check).toMatchObject({ check_id: 5 }))
  })
  it('sin conexión y sin copia lo dice, y se puede terminar sin check', async () => {
    guardarCopiaChecks(YO, [check(2)], Date.now())
    const { almacen } = montar('sin red')
    await terminado('FIC-0001')
    expect(await ventana()).toHaveTextContent('no estaba guardado en este móvil')
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('Sigue sin conexión.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Terminar sin check' }))
    await waitFor(async () => expect((await args(almacen))[0]?.check).toEqual({ sin_check: 'SIN_LEER' }))
  })
  it('un modelo sin check se termina sin preguntar; sin la migración, exactamente como antes', async () => {
    const { almacen } = montar([sin(1, 'MODELO_SIN_CHECK'), sin(2, 'NO_APLICA')])
    await terminado('FIC-0001')
    await waitFor(async () => expect((await args(almacen))[0]?.check).toEqual({ sin_check: 'MODELO_SIN_CHECK' }))
    await terminado('FIC-0002')
    await waitFor(async () => expect((await args(almacen))[1]).toEqual({ trabajo_equipo_id: 2, fecha: expect.any(String) }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('base sin la migración: nada nuevo en la anotación', async () => {
    const { almacen } = montar(null)
    await terminado('FIC-0001')
    await waitFor(async () => expect(await args(almacen)).toEqual([{ trabajo_equipo_id: 1, fecha: expect.any(String) }]))
    expect(leerCopiaChecks(YO).disponible).toBe(false)
  })
})

describe('reglas del check', () => {
  it('lo ya anotado sale puesto; quitarlo se dice expresamente', () => {
    const d = check(1, { lineas: [linea(1, 'Lámpara ficticia', { anotada: { cantidad: 3, causa: 'CAIDA', transporte_por: null } }), linea(2, 'Filtro ficticio')] })
    const r = respuestasIniciales(d)
    expect(r[1]).toMatchObject({ respuesta: 'SI', cantidad: 3, causa: 'CAIDA' })
    expect(paraEnviar(d, { ...r, 1: { ...r[1]!, respuesta: 'NO' }, 2: { ...r[1]!, respuesta: 'NO' } }, true, false).respuestas)
      .toEqual([{ linea_id: 1, respuesta: 'NO', quitar: true }, { linea_id: 2, respuesta: 'NO' }])
  })
  it('al rectificar salen las tareas y los «no» de antes, pero una pieza que ya no está anotada no se da por cambiada', () => {
    const antes = (articulo_id: number, respuesta: 'SI' | 'NO') => ({ articulo_id, respuesta, cantidad: null, causa: null, transporte_por: null })
    const r = respuestasIniciales(check(1, { anterior: [antes(101, 'SI'), antes(102, 'NO'), antes(103, 'SI')] }))
    expect([r[1]?.respuesta, r[2]?.respuesta, r[3]?.respuesta]).toEqual([undefined, 'NO', 'SI'])
  })
  it('lo anotado en la cola después de leer cuenta, dentro y fuera del check', () => {
    const a = (orden: number, operacion: string, articulo_id: number, estado = 'PENDIENTE') => ({ clave: String(orden), operacion, orden, estado, args: { trabajo_equipo_id: 1, articulo_id, cantidad: 2 }, descripcion: 'Pieza cambiada · Fusible ficticio · equipo' }) as unknown as Anotacion
    const d = conLaCola(check(1), [a(20, 'trabajo_pieza_marcar', 101), a(21, 'trabajo_pieza_marcar', 999), a(5, 'trabajo_pieza_marcar', 102, 'REGISTRADA'), a(22, 'trabajo_pieza_marcar', 102, 'RECHAZADA')], 10)
    expect(d.lineas![0].anotada).toMatchObject({ cantidad: 2, causa: 'DESGASTE' })
    expect(d.lineas![1].anotada).toBeNull()
    expect(d.otras).toEqual([{ articulo_id: 999, descripcion: 'Fusible ficticio', cantidad: 2 }])
    expect(queFalta(check(1, { lineas: [linea(1, 'L')], otras: d.otras }), { 1: { respuesta: 'NO', cantidad: 1, causa: 'DESGASTE', por: '' } }, false)).toEqual([])
  })
  it('la copia es de cada cuenta', () => {
    guardarCopiaChecks(YO, [check(1)], 1)
    expect(leerCopiaChecks('otra')).toEqual({ disponible: false, equipos: [] })
  })
})

describe('Ficha del modelo → Check del técnico', () => {
  const pieza = (id: number, descripcion: string, es_servicio = false) => ({ modelo_id: 7, articulo_id: id, cantidad: 1, orden: id, baja_en: null, articulo: { codigo: `9001-${id}`, descripcion, es_servicio } })
  const l = (articulo_id: number, descripcion: string, orden: number, clase = 'PIEZA') => ({ articulo_id, clase, descripcion, orden, obligatorio: true })
  const de7 = { id: 1, modelo_id: 7, version: 3, alta_en: '2026-12-24T10:00:00Z', baja_en: null, lineas: [l(2, 'Filtro ficticio', 2), l(1, 'Lámpara ficticia', 1)] }
  const de8 = { id: 2, modelo_id: 8, version: 1, alta_en: '2026-12-24T10:00:00Z', baja_en: null, modelo: { nombre: 'Mural ficticio 20' }, lineas: [l(1, 'Lámpara ficticia', 1), l(3, 'Limpieza ficticia', 2, 'TAREA'), l(4, 'Placa ficticia', 3)] }
  function modelo(admin: boolean, checks: unknown[] = [de7, de8], error?: string) {
    const f = clienteFalso({ sesionInicial: true, tablas: { modelo_checks: checks, modelo_piezas: [pieza(1, 'Lámpara ficticia'), pieza(2, 'Filtro ficticio'), pieza(3, 'Limpieza ficticia', true)] }, errorTabla: error, rpc: async () => ok(7) } as never)
    render(<CheckModelo cliente={f.cliente} usuarioId={YO} modeloId={7} admin={admin} />)
    return f
  }
  const guardado = (f: ReturnType<typeof clienteFalso>, fn: string) => f.rpc.mock.calls.filter(([n]) => n === fn).map(([, a]) => a as Record<string, unknown>)

  it('administración marca, ordena, pone obligatorio y lo ve como el técnico', async () => {
    const f = modelo(true)
    expect(await screen.findByLabelText('Lámpara ficticia en el check')).toBeChecked()
    await userEvent.click(screen.getByLabelText('Limpieza ficticia en el check'))
    await userEvent.click(screen.getByRole('button', { name: 'Subir Filtro ficticio' }))
    await userEvent.click(screen.getByLabelText('Filtro ficticio: obligatorio'))
    await userEvent.click(screen.getByRole('button', { name: 'Ver como el técnico' }))
    const previa = screen.getByRole('group', { name: 'Vista previa del check' })
    expect(previa).toHaveTextContent('no guarda nada')
    expect(within(previa).getByRole('group', { name: 'Limpieza ficticia' })).toHaveTextContent('Hecha')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar check' }))
    await waitFor(() => expect(guardado(f, 'fn_modelo_check_guardar')).toHaveLength(1))
    expect(guardado(f, 'fn_modelo_check_guardar')[0]).toMatchObject({ p_modelo_id: 7, p_lineas: [{ articulo_id: 2, obligatorio: false }, { articulo_id: 1, obligatorio: true }, { articulo_id: 3, obligatorio: true }] })
  })
  it('copiar enseña antes lo que entra y lo que el modelo no lleva', async () => {
    const f = modelo(true)
    await userEvent.click(await screen.findByRole('button', { name: 'Copiar de otro modelo' }))
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: /^Copiar el check de/ }), 'Mural ficticio 20 (3)')
    const caja = screen.getByRole('group', { name: 'Copiar el check de otro modelo' })
    expect(caja).toHaveTextContent('Se añade al checkLimpieza ficticia')
    expect(caja).toHaveTextContent('Este modelo no lo lleva entre sus piezasPlaca ficticia')
    expect(caja).toHaveTextContent('Ya está en el check y no cambia: Lámpara ficticia.')
    await userEvent.click(within(caja).getByRole('checkbox'))
    await userEvent.click(within(caja).getByRole('button', { name: 'Añadir 2 líneas' }))
    await waitFor(() => expect(guardado(f, 'fn_modelo_check_copiar')[0]).toMatchObject({ p_modelo_id: 7, p_check_id: 2, p_anadir_piezas: true }))
  })
  it('sin check lo dice claramente', async () => {
    modelo(true, [])
    expect(await screen.findByText('Este modelo no tiene check.')).toBeInTheDocument()
  })
  it('la oficina lo ve y no lo cambia', async () => {
    modelo(false)
    expect((await screen.findAllByRole('listitem')).map((x) => x.textContent)).toEqual(['Lámpara ficticia Pieza Obligatorio', 'Filtro ficticio Pieza Obligatorio'])
    expect(screen.queryByRole('button', { name: /Guardar|Copiar/ })).toBeNull()
  })
  it('sin la migración no sale nada', async () => {
    modelo(true, [], 'relation "modelo_checks" does not exist')
    await waitFor(() => expect(screen.queryByText('Check del técnico')).toBeNull())
  })
  it('previaCopia no repite ni inventa', () => {
    expect(previaCopia([], [], [])).toEqual({ entran: [], faltan: [], estan: [] })
  })
})

describe('Oficina', () => {
  const hecho = (mas: Partial<CheckHecho>): CheckHecho => ({ trabajo_check_id: 1, trabajo_id: 5, trabajo_equipo_id: 1, equipo_id: 9, modelo: 'Mural ficticio', numero_serie: 'S1', cantidad: 1, version: 2, sin_check: null, ninguna_pieza: false,
    version_anterior: false, otro_modelo: false, repetido: false, hecho_por_nombre: 'Técnico ficticio', hecho_en: '2026-12-24T10:00:00Z', registrado_en: null, baja_en: null, terminado_en: null, lineas: [], otras: [], ...mas })
  it('qué se cambió, quién, el anterior debajo y los terminados sin check con su motivo', () => {
    const lamp = { descripcion: 'Lámpara ficticia', clase: 'PIEZA' as const, obligatorio: true, respuesta: 'SI' as const, cantidad: 2, causa: 'CAIDA' as const, transporte_por: null, aviso: 'CARGO_REVISADO' as const, quitada: false }
    render(<ChecksHechos por="trabajo" estado={[hecho({ baja_en: '2026-12-24T11:00:00Z', ninguna_pieza: true }), hecho({ trabajo_check_id: 2, lineas: [lamp], version_anterior: true }),
      hecho({ trabajo_check_id: 3, equipo_id: null, cantidad: 2, sin_check: 'APP_ANTERIOR', version: null }), hecho({ trabajo_check_id: null, sin_check: 'ANTERIOR', version: null })]} />)
    const texto = document.body.textContent!
    expect(texto).toContain('Se envió desde una app sin actualizar')
    expect(texto).toMatch(/Cambiada × 2 \(caída o golpe\)Ojo: la oficina ya había revisado su cargo/)
    expect(texto).toMatch(/Técnico ficticio · .*versión 2 \(el check ya había cambiado al llegar\)/)
    expect(texto.indexOf('Cambiada × 2')).toBeLessThan(texto.indexOf('Anterior: se rectificó'))
    expect(texto).toContain('1 equipo se terminó antes de que hubiera check')
  })
})
