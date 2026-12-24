// Tipos de servicio («Tipo de SAT» del plan): los pone cada empresa en Datos → Tipos de servicio (tabla `tipos_servicio`,
// migración 20261224120000). El plan guarda el código en planes.modalidad_sat; vacío = «Sin definir».
// La lógica se guía por los parámetros (dónde se hace, cómo se mueve el equipo), nunca por el nombre ni por el código.
// Se leen directamente; se escriben SOLO con fn_tipo_servicio_guardar (administración). Sin la migración aplicada, o si la lista
// no se puede leer, valen los cinco de siempre: nunca se rompe una pantalla. Repositorio público: sin datos.
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Campo } from './datosMaestros'
import { rpcComoUsuario } from './cola/envio'

export type DondeTipo = 'CENTRO' | 'TALLER' | 'REMOTO'
export type Movimiento = 'NO_SE_MUEVE' | 'TECNICO' | 'CLIENTE' | 'AGENCIA'
export type TipoServicio = {
  codigo: string; nombre: string; explicacion: string | null; donde_se_hace: DondeTipo; movimiento: Movimiento; orden: number; activo: boolean
  /** Cuántos planes lo tienen, también los de baja (solo en v_tipos_servicio). */
  planes?: number
}

/** Los cinco acordados el 11/12/2026: la carga inicial de la tabla y lo que se usa mientras no exista. */
export const TIPOS_DE_SIEMPRE: TipoServicio[] = [
  { codigo: 'RUTA_CENTRO', nombre: 'SAT Ruta Centro', explicacion: 'El técnico se desplaza y lo hace en las instalaciones del cliente.', donde_se_hace: 'CENTRO', movimiento: 'NO_SE_MUEVE', orden: 10, activo: true },
  { codigo: 'RUTA_TALLER', nombre: 'SAT Ruta Taller', explicacion: 'King-Ozono recoge los equipos, los trabaja en taller y los devuelve.', donde_se_hace: 'TALLER', movimiento: 'TECNICO', orden: 20, activo: true },
  { codigo: 'MENSAJERIA', nombre: 'SAT Mensajería', explicacion: 'Recogida y devolución por agencia; el trabajo se hace en taller.', donde_se_hace: 'TALLER', movimiento: 'AGENCIA', orden: 30, activo: true },
  { codigo: 'TALLER', nombre: 'SAT Taller', explicacion: 'El cliente trae y retira el equipo del taller de King-Ozono.', donde_se_hace: 'TALLER', movimiento: 'CLIENTE', orden: 40, activo: true },
  { codigo: 'REMOTO', nombre: 'SAT Remoto', explicacion: 'Asistencia técnica a distancia.', donde_se_hace: 'REMOTO', movimiento: 'NO_SE_MUEVE', orden: 50, activo: true },
]

export const SIN_DEFINIR = 'Sin definir'
export const TEXTO_DONDE_TIPO: Record<DondeTipo, string> = { CENTRO: 'En el centro del cliente', TALLER: 'En el taller', REMOTO: 'A distancia' }
export const TEXTO_MOVIMIENTO: Record<Movimiento, string> = {
  NO_SE_MUEVE: 'No se mueve', TECNICO: 'Lo recoge y lo devuelve el técnico', CLIENTE: 'Lo trae y lo retira el cliente', AGENCIA: 'Va y vuelve por agencia',
}
/** Cómo se puede mover el equipo según dónde se haga (la misma regla que la tabla). */
export const movimientosDe = (donde: DondeTipo): Movimiento[] => (donde === 'TALLER' ? ['TECNICO', 'CLIENTE', 'AGENCIA'] : ['NO_SE_MUEVE'])

const buscar = (tipos: TipoServicio[], codigo: unknown) => tipos.find((t) => t.codigo === codigo)

/** Nombre del tipo de un plan. Un código que no está en la lista se dice tal cual. */
export const textoTipoServicio = (tipos: TipoServicio[], codigo: unknown): string =>
  (codigo == null || codigo === '' ? SIN_DEFINIR : buscar(tipos, codigo)?.nombre ?? String(codigo))

/** Los que se ofrecen: los activos y, aunque esté desactivado, el que ya se tiene. */
export const tiposElegibles = (tipos: TipoServicio[], ...yaPuestos: unknown[]): TipoServicio[] =>
  tipos.filter((t) => t.activo || yaPuestos.includes(t.codigo))
const rotulo = (t: TipoServicio) => (t.activo ? t.nombre : `${t.nombre} (desactivado)`)

/** El «Dónde se hace» que manda el tipo; null si no manda (sin tipo, a distancia o un código que no se conoce). */
export function dondeDelTipo(tipos: TipoServicio[], codigo: unknown): 'CENTRO' | 'TALLER' | null {
  const donde = buscar(tipos, codigo)?.donde_se_hace
  return donde === 'CENTRO' || donde === 'TALLER' ? donde : null
}

/** Los campos de la ficha del plan con los tipos de la base. Con `textos` (el formulario): solo los que se pueden elegir y
 *  «Dónde se hace» como dato derivado. Sin ellos: solo los nombres, para la consulta y el historial
 *  (qué se puede poner lo comprueba la base). */
export function camposConTipos(campos: Campo[], tipos: TipoServicio[], textos?: Record<string, string>, original?: unknown): Campo[] {
  const elegido = textos && buscar(tipos, textos.modalidad_sat)
  const donde = textos ? dondeDelTipo(tipos, textos.modalidad_sat) : null
  return campos.map((c) => {
    if (c.nombre === 'modalidad_sat') {
      if (!textos) return { ...c, opciones: undefined, etiquetasOpciones: Object.fromEntries(tipos.map((t) => [t.codigo, t.nombre])) }
      const lista = tiposElegibles(tipos, textos.modalidad_sat, original)
      // Un código que no está en la lista leída (sin red, por ejemplo) no se pierde: se ve tal cual y el plan se puede guardar.
      const suelto = textos.modalidad_sat && !elegido ? [textos.modalidad_sat] : []
      return { ...c, opciones: [...lista.map((t) => t.codigo), ...suelto], etiquetasOpciones: Object.fromEntries(lista.map((t) => [t.codigo, rotulo(t)])),
        ayuda: elegido?.explicacion ?? c.ayuda }
    }
    // Si un plan antiguo no cuadra con su tipo, el campo sigue editable para poder corregirlo.
    if (c.nombre === 'donde_se_hace' && elegido && donde) {
      return textos.donde_se_hace === donde
        ? { ...c, obligatorio: false, derivado: `Lo pone el tipo de SAT. El equipo ${TEXTO_MOVIMIENTO[elegido.movimiento].toLowerCase()}.` }
        : { ...c, ayuda: `No cuadra con el tipo de SAT, que se hace ${TEXTO_DONDE_TIPO[donde].toLowerCase()}.` }
    }
    return c
  })
}

/** El formulario del plan al tocar un campo: con el tipo va su «Dónde se hace». Al pasar a un tipo que no manda (o a ninguno),
 *  «Dónde se hace» vuelve a `antes`, el que tenía el plan: elegir y quitar un tipo no deja otro cambio detrás. */
export function cambioDePlan(tipos: TipoServicio[], textos: Record<string, string>, nombre: string, valor: string, antes: string): Record<string, string> {
  if (nombre !== 'modalidad_sat') return { [nombre]: valor }
  const donde = dondeDelTipo(tipos, valor) ?? (dondeDelTipo(tipos, textos.modalidad_sat) ? antes : null)
  return donde ? { [nombre]: valor, donde_se_hace: donde } : { [nombre]: valor }
}

// ----------------------------------------------------------------------------- lectura

type ErrorPg = { code?: string; message?: string } | null
const faltaTabla = (e: ErrorPg) => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|Could not find the table/i.test(e.message ?? ''))
const enOrden = (l: TipoServicio[]) => [...l].sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es'))

/** Los tipos de la base; si no se pueden leer (o la base aún no los tiene), los cinco de siempre. Nunca lanza. */
export async function leerTiposServicio(cliente: SupabaseClient): Promise<TipoServicio[]> {
  try {
    const r = await cliente.from('tipos_servicio').select('codigo, nombre, explicacion, donde_se_hace, movimiento, orden, activo')
    return !r.error && Array.isArray(r.data) && r.data.length > 0 ? enOrden(r.data as TipoServicio[]) : TIPOS_DE_SIEMPRE
  } catch {
    return TIPOS_DE_SIEMPRE
  }
}

/** Para Datos → Tipos de servicio: con cuántos planes tiene cada uno. null = la base aún no tiene la tabla. Lanza si falla la lectura. */
export async function leerTiposConPlanes(cliente: SupabaseClient): Promise<TipoServicio[] | null> {
  const r = await cliente.from('v_tipos_servicio').select('codigo, nombre, explicacion, donde_se_hace, movimiento, orden, activo, planes')
  if (faltaTabla(r.error)) return null
  if (r.error) throw new Error(r.error.message)
  return enOrden((r.data ?? []) as TipoServicio[])
}

/** Lo último leído con cada conexión, para que al cambiar de pantalla no parpadeen los nombres. */
const ultimos = new WeakMap<SupabaseClient, TipoServicio[]>()

/** Para las pantallas: al instante, lo último leído (o los cinco de siempre) y, en cuanto llega, la lista de la base. */
export function useTiposServicio(cliente: SupabaseClient): TipoServicio[] {
  const [tipos, setTipos] = useState(() => ultimos.get(cliente) ?? TIPOS_DE_SIEMPRE)
  useEffect(() => {
    let vivo = true
    void leerTiposServicio(cliente).then((t) => { ultimos.set(cliente, t); if (vivo) setTipos(t) })
    return () => { vivo = false }
  }, [cliente])
  return tipos
}

// ----------------------------------------------------------------------------- escritura (solo por la función)

/** Sin `codigo`, lo crea (el código lo pone la base); con él, cambia solo lo que viene. */
export type TipoEntrada = Partial<Pick<TipoServicio, 'codigo' | 'nombre' | 'explicacion' | 'donde_se_hace' | 'movimiento' | 'orden' | 'activo'>>
export const guardarTipoServicio = (cliente: SupabaseClient, usuarioId: string, clave: string, tipo: TipoEntrada) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_tipo_servicio_guardar', { p_clave: clave, p_tipo: tipo })
