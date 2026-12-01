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
    v_pedidos_afectados: [
      { fichero_id: 1, nombre_fichero: 'PEDIDOS_KO-MTO_20261120_00001.txt', estado_fichero: 'IMPORTADO_LIDER', trabajo_id: 61,
        plan_id: '9001-01-01', cambio: 'TRABAJO ANULADO', cambiado_en: '2026-11-25T10:00:00Z', motivo: null, accion: 'REVISAR EN EL ERP' },
    ] as Record<string, unknown>[],
  }
}

/** Propuesta para 9001-01-01: artículos y cantidades de su último pedido; precio, el último del cliente. */
export const PROPUESTA_0101 = [
  { orden: 1, referencia: 'FIC-MTO-A', descripcion: 'Mantenimiento ficticio A', cantidad_centesimas: 200, pvp_centimos: 4500,
    origen: 'ULTIMO_PEDIDO_PLAN', precio_plan_id: '9001-02-01', precio_fecha: '2026-11-28' },
  { orden: 2, referencia: 'FIC-MTO-B', descripcion: 'Mantenimiento ficticio B', cantidad_centesimas: 150, pvp_centimos: 3990,
    origen: 'ULTIMO_PEDIDO_PLAN', precio_plan_id: '9001-01-01', precio_fecha: '2026-11-15' },
]

/** Propuesta para 9001-02-01 (nunca tuvo pedido): artículos del cliente, sin cantidad. */
export const PROPUESTA_0201 = [
  { orden: 1, referencia: 'FIC-MTO-A', descripcion: 'Mantenimiento ficticio A', cantidad_centesimas: null, pvp_centimos: 4500,
    origen: 'CLIENTE', precio_plan_id: '9001-02-01', precio_fecha: '2026-11-28' },
]
