// Pedidos ficticios (cliente 9001, artículos ficticios) para preparar pedidos (#118). Sin datos reales.
const centro = (n: string) => ({ nombre: `Centro ficticio ${n}`, clientes: { nombre: 'Cliente ficticio 9001', codigo_erp: '9001' } })

/** Contenido de un fichero tal como lo devuelve PostgREST (bytea en hexadecimal). «;» = 3b, «ñ» en cp1252 = f1. */
export const CONTENIDO_HEX = '\\x313b433930303158303b4e6f6d62726520f10d0a'

export function tablasPedidos() {
  return {
    planes: [
      { id: '9001-01-01', cantidad_prevista: 3, descripcion_equipos: 'Generadores ficticios', centros: centro('01') },
      { id: '9001-02-01', cantidad_prevista: null, descripcion_equipos: null, centros: centro('02') },
    ] as Record<string, unknown>[],
    pedidos_ficheros: [
      { id: 2, nombre_fichero: 'PEDIDOS_KO-MTO_20261130_00002.txt', trabajo_ids: [71, 72], estado: 'GENERADO',
        generado_en: '2026-11-30T10:00:00Z', importado_en: null, contenido: CONTENIDO_HEX },
      // El que devuelve fn_pedidos_preparar en las pruebas de preparar (ya registrado al generarlo).
      { id: 3, nombre_fichero: 'PEDIDOS_KO-MTO_20261202_00003.txt', trabajo_ids: [81], estado: 'GENERADO',
        generado_en: '2026-12-02T09:00:00Z', importado_en: null, contenido: CONTENIDO_HEX },
      { id: 1, nombre_fichero: 'PEDIDOS_KO-MTO_20261120_00001.txt', trabajo_ids: [61], estado: 'IMPORTADO_LIDER',
        generado_en: '2026-11-20T10:00:00Z', importado_en: '2026-11-21T10:00:00Z', contenido: CONTENIDO_HEX },
    ] as Record<string, unknown>[],
    // Desglose del fichero 2 (trabajos 71 y 72): líneas vigentes (la anulada no sale) y progreso.
    trabajos: [
      { id: 71, plan_id: '9001-01-01', estado: 'ABIERTO', su_pedido: 'PC-FICTICIO-1', abierto_en: '2026-11-30T10:00:00Z', cerrado_en: null },
      { id: 72, plan_id: '9001-02-01', estado: 'ABIERTO', su_pedido: null, abierto_en: '2026-11-30T10:00:00Z', cerrado_en: null },
    ] as Record<string, unknown>[],
    pedido_lineas: [
      { trabajo_id: 72, orden: 1, referencia: 'FIC-MTO-A', descripcion: 'Mantenimiento ficticio A', cantidad_centesimas: 3000, pvp_centimos: 4500, anulada: false },
      { trabajo_id: 71, orden: 2, referencia: 'FIC-MTO-B', descripcion: 'Mantenimiento ficticio B', cantidad_centesimas: 150, pvp_centimos: 3990, anulada: false },
      { trabajo_id: 71, orden: 1, referencia: 'FIC-MTO-A', descripcion: 'Mantenimiento ficticio A', cantidad_centesimas: 200, pvp_centimos: 4500, anulada: false },
      { trabajo_id: 71, orden: 1, referencia: 'FIC-VIEJA', descripcion: 'Línea anulada', cantidad_centesimas: 100, pvp_centimos: 100, anulada: true },
    ] as Record<string, unknown>[],
    v_trabajos_progreso: [
      { trabajo_id: 71, alcance_vigente: 3, terminados: 3, entregados: 1, pendientes_entrega: 2, completo: true },
      { trabajo_id: 72, alcance_vigente: null, terminados: 0, entregados: 0, pendientes_entrega: 0, completo: false },
    ] as Record<string, unknown>[],
    v_pedidos_afectados: [
      { fichero_id: 1, nombre_fichero: 'PEDIDOS_KO-MTO_20261120_00001.txt', estado_fichero: 'IMPORTADO_LIDER', trabajo_id: 61,
        plan_id: '9001-01-01', cambio: 'TRABAJO ANULADO', cambiado_en: '2026-11-25T10:00:00Z', motivo: null, accion: 'REVISAR EN EL ERP' },
    ] as Record<string, unknown>[],
  }
}

/** Propuesta para 9001-01-01: artículos y cantidades de su último pedido; precio, el último del cliente. */
export const PROPUESTA_0101 = [
  { orden: 1, referencia: 'FIC-MTO-A', descripcion: 'Mantenimiento ficticio A', cantidad_centesimas: 200, pvp_centimos: 4500,
    origen: 'ULTIMO_PEDIDO_PLAN', precio_plan_id: '9001-02-01', precio_fecha: '2026-11-28', precio_origen: 'PEDIDO' },
  { orden: 2, referencia: 'FIC-MTO-B', descripcion: 'Mantenimiento ficticio B', cantidad_centesimas: 150, pvp_centimos: 3990,
    origen: 'ULTIMO_PEDIDO_PLAN', precio_plan_id: '9001-01-01', precio_fecha: '2026-11-15', precio_origen: 'PEDIDO' },
  // Sin pedido de KO-MTO con este artículo: el precio sale del último albarán del ERP (sin plan).
  { orden: 3, referencia: 'FIC-MTO-C', descripcion: 'Mantenimiento ficticio C', cantidad_centesimas: 100, pvp_centimos: 1250,
    origen: 'ULTIMO_PEDIDO_PLAN', precio_plan_id: null, precio_fecha: '2026-10-15', precio_origen: 'ALBARAN' },
]

/** Propuesta para 9001-02-01 (nunca tuvo pedido): artículos del cliente, sin cantidad. */
export const PROPUESTA_0201 = [
  { orden: 1, referencia: 'FIC-MTO-A', descripcion: 'Mantenimiento ficticio A', cantidad_centesimas: null, pvp_centimos: 4500,
    origen: 'CLIENTE', precio_plan_id: '9001-02-01', precio_fecha: '2026-11-28', precio_origen: 'PEDIDO' },
]

type Fila = Record<string, unknown>
/**
 * Doble de prueba de v_pedidos_ficheros_importables (#133): se calcula en cada lectura a partir de las
 * tablas de la prueba (pedidos_ficheros y v_pedidos_afectados), para que los cambios «de otra sesión»
 * se vean. La regla de verdad está en la base de datos y la prueban sus pruebas pgTAP; la pantalla
 * solo lee la vista. Si la prueba ya trae la vista, se respeta tal cual.
 */
export function conVistaImportables<T extends Record<string, unknown[]>>(t: T): T {
  if ('v_pedidos_ficheros_importables' in t) return t
  Object.defineProperty(t, 'v_pedidos_ficheros_importables', {
    enumerable: false,
    get() {
      const fs = (t.pedidos_ficheros ?? []) as Fila[]
      const avisos = new Set(((t.v_pedidos_afectados ?? []) as Fila[]).map((a) => a.fichero_id))
      return fs.map((f) => {
        const mios = (f.trabajo_ids as number[]) ?? []
        const s = fs.filter((o) => o.id !== f.id && (o.estado === 'GENERADO' || o.estado === 'IMPORTADO_LIDER')
            && ((o.trabajo_ids as number[]) ?? []).some((x) => mios.includes(x))
            && ((o.generado_en as string) > (f.generado_en as string) || (o.generado_en === f.generado_en && (o.id as number) > (f.id as number))))
          .sort((a, b) => ((a.generado_en as string) < (b.generado_en as string) ? -1 : 1))[0]
        const motivo = f.estado === 'ANULADO' ? 'RETIRADO' : f.estado === 'IMPORTADO_LIDER' ? 'YA_IMPORTADO'
          : s ? 'SUSTITUIDO' : avisos.has(f.id) ? 'CON_AVISOS' : null
        return { fichero_id: f.id, nombre_fichero: f.nombre_fichero, estado: f.estado, generado_en: f.generado_en, trabajo_ids: f.trabajo_ids,
          importable: motivo === null, motivo, sustituido_por_id: s?.id ?? null, sustituido_por: s?.nombre_fichero ?? null }
      })
    },
  })
  return t
}
