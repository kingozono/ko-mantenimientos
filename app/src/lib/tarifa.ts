// Tarifa SAT y precios pactados (administración, 24/12/2026): Datos → Tarifa SAT, la ficha del plan y de dónde sale el precio de un pedido.
// Se leen con fn_tarifa_lista y fn_plan_precios (oficina y administración) y se escriben SOLO con fn_tarifa_guardar, fn_tarifa_grupo_guardar,
// fn_tarifa_concepto_guardar y fn_plan_precios_guardar (administración). Los precios son netos, en céntimos; no hay precios de compra. Sin la
// migración 20261224140000 aplicada, las lecturas devuelven null y todo sigue como antes. Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'
import { aCentimos, euros, leerCoberturas, type CoberturaElegible } from './articulos'
import { faltaEnLaBase } from './coberturas'
import { leerTiposServicio, type TipoServicio } from './tiposServicio'
import { normalizarNombre } from './clasificacionArticulos'
import type { CeldaExcel, ColumnaExcel } from './excel'

export type PrecioTarifa = {
  modelo_id: number | null; grupo_id: number | null; concepto: string | null; tipo_servicio: string | null; cobertura: string | null
  precio_centimos: number | null; desde: string | null; proximo_centimos: number | null; proximo_desde: string | null
}
export type GrupoTarifa = { id: number; nombre: string; activo: boolean }
export type Concepto = { codigo: string; nombre: string; activo: boolean }
export type ModeloTarifa = { id: number; nombre: string; tarifa_grupo_id: number | null }
/** Un renglón de la tarifa: un grupo de modelos, un modelo suelto o un concepto sin modelo. */
export type Destino = { clave: string; que: 'grupo' | 'modelo' | 'concepto'; nombre: string; modelos: string[]; datos: { modelo_id: number } | { grupo_id: number } | { concepto: string } }
export type Tarifa = {
  /** El día del que son los precios. */
  fecha: string; precios: PrecioTarifa[]; grupos: GrupoTarifa[]; conceptos: Concepto[]; modelos: ModeloTarifa[]; tipos: TipoServicio[]; coberturas: CoberturaElegible[]
}

/** Todo lo de la tarifa, con los precios que valen ese día. null si la base aún no la tiene. */
export async function leerTarifa(cliente: SupabaseClient, fecha: string): Promise<Tarifa | null> {
  const [p, g, c, m, tipos, coberturas] = await Promise.all([
    cliente.rpc('fn_tarifa_lista', { p_fecha: fecha }), cliente.from('tarifa_grupos').select('id, nombre, activo').order('nombre'),
    cliente.from('tarifa_conceptos').select('codigo, nombre, activo').order('nombre'),
    cliente.from('modelos_equipos').select('id, nombre, tarifa_grupo_id').eq('activo', true).order('nombre'), leerTiposServicio(cliente), leerCoberturas(cliente)])
  for (const r of [p, g, c, m]) if (r.error) { if (faltaEnLaBase(r.error)) return null; throw new Error(r.error.message) }
  if (!Array.isArray(p.data)) return null
  return { fecha, precios: p.data as PrecioTarifa[], grupos: (g.data ?? []) as GrupoTarifa[], conceptos: (c.data ?? []) as Concepto[], modelos: (m.data ?? []) as ModeloTarifa[],
    tipos: tipos.filter((t) => t.activo), coberturas: (coberturas ?? []).filter((x) => x.activa !== false) }
}

export function destinos(t: Tarifa): Destino[] {
  return [
    ...t.grupos.filter((g) => g.activo).map((g): Destino => ({ clave: `g${g.id}`, que: 'grupo', nombre: g.nombre, modelos: t.modelos.filter((m) => m.tarifa_grupo_id === g.id).map((m) => m.nombre), datos: { grupo_id: g.id } })),
    ...t.modelos.filter((m) => m.tarifa_grupo_id == null).map((m): Destino => ({ clave: `m${m.id}`, que: 'modelo', nombre: m.nombre, modelos: [], datos: { modelo_id: m.id } })),
  ].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }))
}
export const conceptosTarifa = (t: Tarifa): Destino[] => t.conceptos.filter((c) => c.activo).map((c) => ({ clave: `c${c.codigo}`, que: 'concepto', nombre: c.nombre, modelos: [], datos: { concepto: c.codigo } }))

export const claveCasilla = (d: string, tipo: string | null, cobertura: string | null) => JSON.stringify([d, tipo, cobertura])
export function indicePrecios(t: Tarifa): Map<string, PrecioTarifa> {
  return new Map(t.precios.map((p) => [claveCasilla(p.grupo_id != null ? `g${p.grupo_id}` : p.modelo_id != null ? `m${p.modelo_id}` : `c${p.concepto}`, p.tipo_servicio, p.cobertura), p]))
}
/** Las coberturas activas y, al final, los planes sin cobertura. */
export const columnasCobertura = (t: Tarifa): { codigo: string | null; nombre: string }[] => [...t.coberturas.map((c) => ({ codigo: c.codigo, nombre: c.nombre })), { codigo: null, nombre: 'Sin cobertura' }]

export type CambioTarifa = { modelo_id?: number; grupo_id?: number; concepto?: string; tipo_servicio: string | null; cobertura: string | null; precio_centimos: number | null; antes: number | null }
export type CambioVisto = { clave: string; nombre: string; detalle: string; cambio: CambioTarifa }

/** Lo escrito en las casillas → qué cambia de verdad. Una casilla vacía es «sin precio». */
export function cambiosDeCasillas(t: Tarifa, textos: Map<string, string>): { cambios: CambioVisto[]; errores: string[] } {
  const indice = indicePrecios(t), por = new Map([...destinos(t), ...conceptosTarifa(t)].map((d) => [d.clave, d]))
  const cambios: CambioVisto[] = [], errores: string[] = []
  const nombreCob = new Map(columnasCobertura(t).map((c) => [c.codigo, c.nombre])), nombreTipo = new Map(t.tipos.map((x) => [x.codigo, x.nombre]))
  for (const [clave, texto] of textos) {
    const [d, tipo, cob] = JSON.parse(clave) as [string, string | null, string | null]
    const destino = por.get(d)
    if (!destino) continue
    const detalle = destino.que === 'concepto' ? 'Sin modelo' : `${nombreTipo.get(tipo!) ?? tipo} · ${nombreCob.get(cob) ?? cob}`
    const precio = aCentimos(texto), antes = indice.get(clave)?.precio_centimos ?? null
    if (Number.isNaN(precio) || (precio ?? 0) > 100000000) { errores.push(`${destino.nombre}, ${detalle}: «${texto}» no es un precio`); continue }
    if (precio === antes) continue
    cambios.push({ clave, nombre: destino.nombre, detalle, cambio: { ...destino.datos, tipo_servicio: tipo, cobertura: cob, precio_centimos: precio, antes } })
  }
  return { cambios, errores }
}
export const textoPrecioTarifa = (c: number | null | undefined) => (c == null ? 'sin precio' : euros(c))

export const guardarTarifa = (cliente: SupabaseClient, usuarioId: string, clave: string, desde: string, cambios: CambioTarifa[]) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_tarifa_guardar', { p_clave: clave, p_desde: desde, p_cambios: cambios })
export const guardarGrupoTarifa = (cliente: SupabaseClient, usuarioId: string, clave: string, grupo: { id?: number; nombre?: string; activo?: boolean; modelos?: number[] }) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_tarifa_grupo_guardar', { p_clave: clave, p_grupo: grupo })
export const guardarConcepto = (cliente: SupabaseClient, usuarioId: string, clave: string, concepto: { codigo?: string; nombre?: string; activo?: boolean }) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_tarifa_concepto_guardar', { p_clave: clave, p_concepto: concepto })

// ----------------------------------------------------------------------------- precios de un plan

export type PrecioPlan = {
  plan_id: string; cliente: string | null; centro: string | null; modelo_id: number; modelo: string; equipos: number; tipo_servicio: string | null; cobertura: string | null
  pactado_centimos: number | null; pactado_en: string | null; pactado_por: string | null; pactado_nota: string | null
  tarifa_centimos: number | null; tarifa_desde: string | null; tarifa_grupo: string | null
}
/** Los de un plan; los de un trabajo (con su cobertura y la tarifa del día en que se abrió); o, sin nada, los de todos los planes activos. */
export async function leerPreciosPlan(cliente: SupabaseClient, de: { plan?: string; trabajo?: number } = {}): Promise<PrecioPlan[] | null> {
  const todos: PrecioPlan[] = [], uno = de.plan != null || de.trabajo != null
  for (;;) {
    const pide = cliente.rpc('fn_plan_precios', { p_plan_id: de.plan ?? null, p_trabajo_id: de.trabajo ?? null })
    const { data, error } = await (uno ? pide : pide.range(todos.length, todos.length + 999)) // todos los planes: de mil en mil
    if (error) { if (faltaEnLaBase(error)) return null; throw new Error(error.message) }
    if (!Array.isArray(data)) return null
    todos.push(...data as PrecioPlan[])
    if (uno || data.length < 1000) return todos
  }
}
export type CambioPactado = { plan_id: string; modelo_id: number; precio_centimos: number | null; antes: number | null; nota?: string | null }
export const guardarPactados = (cliente: SupabaseClient, usuarioId: string, clave: string, cambios: CambioPactado[]) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_plan_precios_guardar', { p_clave: clave, p_cambios: cambios })

// ----------------------------------------------------------------------------- Excel

const NOMBRE = 'Modelo o grupo', QUE = 'Qué es', SUELTO = 'Precio sin modelo'
const TEXTO_QUE = { grupo: 'Grupo', modelo: 'Modelo', concepto: 'Sin modelo' } as const
const tituloCasilla = (tipo: string, cob: string) => `${tipo} · ${cob}`
export type TablaExcel = { columnas: ColumnaExcel[]; filas: CeldaExcel[][] }

export function excelTarifa(t: Tarifa): TablaExcel {
  const indice = indicePrecios(t), cobs = columnasCobertura(t), casillas = t.tipos.flatMap((x) => cobs.map((c) => ({ tipo: x, cob: c })))
  const precio = (d: Destino, tipo: string | null, cob: string | null) => indice.get(claveCasilla(d.clave, tipo, cob))?.precio_centimos ?? null
  return {
    columnas: [{ titulo: NOMBRE, tipo: 'texto', ancho: 34 }, { titulo: QUE, tipo: 'texto', ancho: 12 },
      ...casillas.map(({ tipo, cob }): ColumnaExcel => ({ titulo: tituloCasilla(tipo.nombre, cob.nombre), tipo: 'euros', ancho: 24 })), { titulo: SUELTO, tipo: 'euros', ancho: 18 }],
    filas: [...destinos(t).map((d) => [d.nombre, TEXTO_QUE[d.que], ...casillas.map(({ tipo, cob }) => precio(d, tipo.codigo, cob.codigo)), null]),
      ...conceptosTarifa(t).map((d) => [d.nombre, TEXTO_QUE.concepto, ...casillas.map(() => null), precio(d, null, null)])],
  }
}
const columna = (cab: string[], titulo: string) => cab.findIndex((x) => normalizarNombre(x) === normalizarNombre(titulo))

/** De un Excel como el que se exporta a las casillas que trae. Un renglón o una columna que no viene no se toca; una casilla vacía es «sin precio». */
export function leerExcelTarifa(t: Tarifa, filas: string[][]): { textos: Map<string, string>; errores: string[] } {
  const [cab = [], ...resto] = filas, errores: string[] = [], textos = new Map<string, string>()
  const iNombre = columna(cab, NOMBRE), iQue = columna(cab, QUE), iSuelto = columna(cab, SUELTO)
  if (iNombre < 0) return { textos, errores: [`Falta la columna «${NOMBRE}»: usa el Excel que se exporta aquí`] }
  const casillas = t.tipos.flatMap((x) => columnasCobertura(t).map((c) => ({ tipo: x.codigo, cob: c.codigo, i: columna(cab, tituloCasilla(x.nombre, c.nombre)) }))).filter((c) => c.i >= 0)
  const conocidas = new Set([iNombre, iQue, iSuelto, ...casillas.map((c) => c.i)])
  cab.forEach((x, i) => { if (x.trim() && !conocidas.has(i)) errores.push(`La columna «${x}» no es de ningún tipo de servicio y cobertura activos`) })
  const todos = [...destinos(t), ...conceptosTarifa(t)], vistos = new Map<string, number>()
  resto.forEach((f, n) => {
    const nombre = (f[iNombre] ?? '').trim(), que = normalizarNombre(f[iQue] ?? '')
    if (!f.some((x) => x.trim())) return
    const suyos = todos.filter((d) => normalizarNombre(d.nombre) === normalizarNombre(nombre) && (!que || normalizarNombre(TEXTO_QUE[d.que]) === que))
    if (suyos.length !== 1) {
      const enGrupo = t.modelos.find((m) => m.tarifa_grupo_id != null && normalizarNombre(m.nombre) === normalizarNombre(nombre))
      errores.push(`Fila ${n + 2}: ${suyos.length > 1 ? `hay más de un «${nombre}»: di en «${QUE}» cuál es` : enGrupo ? `«${nombre}» toma el precio de su grupo` : `«${nombre || 'sin nombre'}» no está en la tarifa`}`)
      return
    }
    const d = suyos[0]
    if (vistos.has(d.clave)) { errores.push(`Fila ${n + 2}: «${nombre}» ya venía en la fila ${vistos.get(d.clave)}`); return }
    vistos.set(d.clave, n + 2)
    if (d.que === 'concepto') { if (iSuelto >= 0) textos.set(claveCasilla(d.clave, null, null), f[iSuelto] ?? '') }
    else for (const c of casillas) textos.set(claveCasilla(d.clave, c.tipo, c.cob), f[c.i] ?? '')
  })
  return { textos, errores }
}

const PACTADO = 'Precio pactado', NOTA = 'Nota'
export const excelPactados = (l: PrecioPlan[]): TablaExcel => ({
  columnas: [{ titulo: 'Plan', tipo: 'texto', ancho: 14 }, { titulo: 'Cliente', tipo: 'texto', ancho: 34 }, { titulo: 'Centro', tipo: 'texto', ancho: 28 }, { titulo: 'Modelo', tipo: 'texto', ancho: 28 },
    { titulo: 'Equipos', tipo: 'numero', ancho: 9 }, { titulo: 'Precio de tarifa', tipo: 'euros', ancho: 16 }, { titulo: PACTADO, tipo: 'euros', ancho: 16 }, { titulo: NOTA, tipo: 'texto', ancho: 36 }],
  filas: l.map((p) => [p.plan_id, p.cliente, p.centro, p.modelo, p.equipos, p.tarifa_centimos, p.pactado_centimos, p.pactado_nota]),
})
export type PactadoVisto = { plan: string; modelo: string; antes: number | null; tarifa: number | null; cambio: CambioPactado }
/** Solo cuentan el plan, el modelo, el precio pactado y la nota. Un renglón que no viene no se toca; un precio vacío quita el pactado. */
export function leerExcelPactados(lista: PrecioPlan[], filas: string[][]): { cambios: PactadoVisto[]; errores: string[] } {
  const [cab = [], ...resto] = filas, errores: string[] = [], cambios: PactadoVisto[] = []
  const [iPlan, iModelo, iPrecio, iNota] = ['Plan', 'Modelo', PACTADO, NOTA].map((x) => columna(cab, x))
  if (iPlan < 0 || iModelo < 0 || iPrecio < 0) return { cambios, errores: [`Faltan columnas: hacen falta «Plan», «Modelo» y «${PACTADO}»`] }
  const por = new Map(lista.map((p) => [`${p.plan_id}|${normalizarNombre(p.modelo)}`, p])), vistos = new Set<string>()
  resto.forEach((f, n) => {
    if (!f.some((x) => x.trim())) return
    const plan = (f[iPlan] ?? '').trim(), modelo = (f[iModelo] ?? '').trim(), k = `${plan}|${normalizarNombre(modelo)}`, p = por.get(k)
    if (!p) { errores.push(`Fila ${n + 2}: el plan ${plan || '(vacío)'} no tiene el modelo «${modelo}»`); return }
    if (vistos.has(k)) { errores.push(`Fila ${n + 2}: ${plan} · ${modelo} está repetido`); return }
    vistos.add(k)
    const precio = aCentimos(f[iPrecio]), nota = iNota < 0 ? p.pactado_nota : (f[iNota] ?? '').trim() || null
    if (Number.isNaN(precio) || (precio ?? 0) > 100000000) { errores.push(`Fila ${n + 2}: «${f[iPrecio]}» no es un precio`); return }
    if ((nota?.length ?? 0) > 300) { errores.push(`Fila ${n + 2}: la nota pasa de 300 letras`); return }
    if (precio === p.pactado_centimos && (precio == null || nota === p.pactado_nota)) return
    cambios.push({ plan, modelo: p.modelo, antes: p.pactado_centimos, tarifa: p.tarifa_centimos, cambio: { plan_id: plan, modelo_id: p.modelo_id, precio_centimos: precio, antes: p.pactado_centimos, nota } })
  })
  return { cambios, errores }
}
