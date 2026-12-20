// Historial de equipos entregados (#261): pantalla aparte de «Equipos», solo lectura.
// Lee `trabajo_equipos` en situación ENTREGADO (sin anular), aunque su trabajo esté cerrado, con su trabajo,
// plan, centro y cliente y, si está identificado, el equipo. Los permisos de fila deciden qué ve cada perfil
// (el técnico, solo sus trabajos). No calcula nada de negocio: solo lista y filtra lo ya registrado.
// Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'

export type FilaEntregada = {
  id: number
  trabajo_id: number
  equipo_id: number | null
  cantidad: number
  terminado_en: string | null
  entregado_en: string
  trabajos: {
    id: number
    tipo: string
    estado: 'ABIERTO' | 'CERRADO' | 'ANULADO'
    plan_id: string | null   // null: trabajo sin plan (#403)
    planes: { centros: { numero: string; nombre: string | null; poblacion: string | null; clientes: { codigo_erp: string; nombre: string } | null } | null } | null
    /** Centro propio del trabajo (migración 190000): el único que tiene un trabajo sin plan. */
    centros?: { numero: string; nombre: string | null; poblacion: string | null; clientes: { codigo_erp: string; nombre: string } | null } | null
  } | null
  equipos: { modelo: string | null; numero_serie: string | null } | null
}

export const COLUMNAS_ENTREGADOS = 'id, trabajo_id, equipo_id, cantidad, terminado_en, entregado_en, '
  + 'trabajos!inner(id, tipo, estado, plan_id, centros(numero, nombre, poblacion, clientes(codigo_erp, nombre)), planes(centros(numero, nombre, poblacion, clientes(codigo_erp, nombre)))), '
  + 'equipos!trabajo_equipos_equipo_id_fkey(modelo, numero_serie)'

const PAGINA = 1000

/** Entregas entre dos fechas (ambas incluidas), de la más reciente a la más antigua. */
export async function leerEntregados(cliente: SupabaseClient, desde: string, hasta: string): Promise<FilaEntregada[]> {
  const filas: FilaEntregada[] = []
  for (let i = 0; ; i += PAGINA) {
    const { data, error } = await cliente.from('trabajo_equipos').select(COLUMNAS_ENTREGADOS)
      .eq('situacion', 'ENTREGADO').eq('anulado', false)
      .gte('entregado_en', desde).lte('entregado_en', hasta)
      .order('entregado_en', { ascending: false }).order('id', { ascending: false })
      .range(i, i + PAGINA - 1)
    if (error) throw new Error(error.message)
    const lote = (data ?? []) as unknown as FilaEntregada[]
    filas.push(...lote)
    if (lote.length < PAGINA) return filas
  }
}

export const nombreEntregado = (f: FilaEntregada) => (f.equipo_id != null
  ? `${f.equipos?.modelo ?? 'Equipo'}${f.equipos?.numero_serie ? ` · nº ${f.equipos.numero_serie}` : ''}`
  : `${f.cantidad} ${f.cantidad === 1 ? 'equipo sin identificar' : 'equipos sin identificar'}`)

export function textoClienteCentro(f: FilaEntregada): string {
  const c = f.trabajos?.centros ?? f.trabajos?.planes?.centros
  if (!c) return ''
  const cliente = c.clientes ? `${c.clientes.codigo_erp} ${c.clientes.nombre}` : ''
  const centro = [`centro ${c.numero}`, c.nombre, c.poblacion].filter(Boolean).join(' · ')
  return [cliente, centro].filter(Boolean).join(' · ')
}

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Filtro de texto: plan, cliente (código o nombre), centro, población, modelo o nº de serie. */
export function filtrarEntregados(filas: FilaEntregada[], texto: string): FilaEntregada[] {
  const t = sinTildes(texto.trim())
  if (!t) return filas
  return filas.filter((f) => sinTildes([f.trabajos?.plan_id ?? '', textoClienteCentro(f), nombreEntregado(f)].join(' ')).includes(t))
}

/** Total de equipos (los bloques sin identificar cuentan por su cantidad). */
export const totalEquipos = (filas: FilaEntregada[]) => filas.reduce((n, f) => n + f.cantidad, 0)
