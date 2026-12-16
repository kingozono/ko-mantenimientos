// Avisos ficticios (cliente 9001) para la pantalla de avisos (#114). Sin datos reales.
import { CATALOGO_TIPOS } from '../lib/nuevoTrabajo'
const base = { cliente_codigo: '9001', cliente: 'Cliente ficticio 9001', poblacion: 'Municipio ficticio', quien_llama: null,
  telefono: null, trabajo_id: null, presupuesto_enviado_en: null, resolucion: null, cerrado_en: null }

export function tablasAvisos() {
  return {
    v_avisos: [
      { ...base, id: 1, tipo: 'INCIDENCIA', estado: 'ABIERTO', recibido_en: '2026-11-28T09:00:00Z', dias_abierto: 3,
        plan_id: '9001-01-01', centro_id: 1, centro_numero: '01', centro: 'Centro ficticio 01', quien_llama: 'Persona ficticia',
        telefono: '000000001', descripcion: 'El generador ficticio no arranca' },
      { ...base, id: 2, tipo: 'PRESUPUESTO', estado: 'ABIERTO', recibido_en: '2026-12-01T08:00:00Z', dias_abierto: 0,
        plan_id: null, centro_id: 2, centro_numero: '02', centro: 'Centro ficticio 02', descripcion: 'Pide presupuesto de un equipo ficticio' },
      { ...base, id: 3, tipo: 'REPARACION', estado: 'ABIERTO', recibido_en: '2026-11-30T09:00:00Z', dias_abierto: 1,
        plan_id: '9001-01-01', centro_id: 1, centro_numero: '01', centro: 'Centro ficticio 01', trabajo_id: 81, descripcion: 'Reparación ficticia' },
      { ...base, id: 4, tipo: 'PEDIDO_MANTENIMIENTO', estado: 'CERRADO', recibido_en: '2026-11-20T09:00:00Z', dias_abierto: 11,
        plan_id: '9001-01-01', centro_id: 1, centro_numero: '01', centro: 'Centro ficticio 01', descripcion: 'Pide mantenimiento ficticio',
        resolucion: 'Programado en una salida ficticia', cerrado_en: '2026-11-21T09:00:00Z' },
    ] as Record<string, unknown>[],
    centros: [
      { id: 1, numero: '01', nombre: 'Centro ficticio 01', poblacion: 'Municipio ficticio', activo: true, clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio 9001' } },
      { id: 2, numero: '02', nombre: 'Centro ficticio 02', poblacion: 'Municipio ficticio', activo: true, clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio 9001' } },
    ] as Record<string, unknown>[],
    planes: [
      { id: '9001-01-01', centro_id: 1, situacion: 'ACTIVO', activo: true },
    ] as Record<string, unknown>[],
    // Catálogo de tipos (trabajo_tipos, 190000) para «Nuevo trabajo»: las mismas filas iniciales que la migración.
    trabajo_tipos: CATALOGO_TIPOS.map((t) => ({ ...t })) as Record<string, unknown>[],
  }
}
