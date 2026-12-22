// Datos ficticios del Mapa de Planes SAT: planes 9001, clientes y centros inventados, códigos postales genéricos de
// capital de provincia e importes inventados. Sin datos reales. Las cifras esperadas están calculadas a mano en las pruebas.
import type { DatosMapa } from '../lib/mapaSat'

export const HOY_MAPA = '2026-12-22'

export function datosMapaFicticios(): DatosMapa {
  return {
    hoy: HOY_MAPA,
    planes: [
      // Hecho este año y el siguiente vencimiento en 2027 → cumplido.
      { plan_id: '9001-01-01', centro_id: 1, situacion: 'ACTIVO', estado: 'AL DÍA', prioridad: 'P2', vencimiento: '2027-03-10', dias: 78, ultimo_servicio_vigente: '2026-03-10', periodicidad_aplicada: 12 },
      // Vencido desde noviembre → pendiente, vencido y P1.
      { plan_id: '9001-02-01', centro_id: 2, situacion: 'ACTIVO', estado: 'VENCIDO', prioridad: 'P1', vencimiento: '2026-11-01', dias: -51, ultimo_servicio_vigente: '2025-11-01', periodicidad_aplicada: 12 },
      // Semestral: hecho en junio, pero vuelve a vencer en diciembre → pendiente, vencido y P1.
      { plan_id: '9001-03-01', centro_id: 3, situacion: 'ACTIVO', estado: 'VENCIDO', prioridad: 'P1', vencimiento: '2026-12-15', dias: -7, ultimo_servicio_vigente: '2026-06-15', periodicidad_aplicada: 6 },
      // Hecho en enero y vence en enero de 2027 → cumplido y próximo (19 días).
      { plan_id: '9001-04-01', centro_id: 4, situacion: 'ACTIVO', estado: 'PRÓXIMO', prioridad: 'P2', vencimiento: '2027-01-10', dias: 19, ultimo_servicio_vigente: '2026-01-10', periodicidad_aplicada: 12 },
      // Sin fecha ni periodicidad → no entra en el cumplido y no tiene importe.
      { plan_id: '9001-05-01', centro_id: 5, situacion: 'ACTIVO', estado: 'FALTA FECHA', prioridad: 'P2', vencimiento: null, dias: null, ultimo_servicio_vigente: null, periodicidad_aplicada: null },
      // Centro sin código postal válido: cuenta en el total, no en el mapa. Vence en 8 días → pendiente y próximo.
      { plan_id: '9001-06-01', centro_id: 6, situacion: 'ACTIVO', estado: 'PRÓXIMO', prioridad: 'P2', vencimiento: '2026-12-30', dias: 8, ultimo_servicio_vigente: '2025-12-30', periodicidad_aplicada: 12 },
      // A RECUPERAR: no es plan activo; solo cuenta como vencido (como en Planes SAT).
      { plan_id: '9001-07-01', centro_id: 1, situacion: 'A RECUPERAR', estado: 'VENCIDO', prioridad: 'P3', vencimiento: '2025-05-01', dias: -600, ultimo_servicio_vigente: '2024-05-01', periodicidad_aplicada: 12 },
    ],
    centros: [
      { id: 1, cliente_id: 1, nombre: 'Centro ficticio 01', codigo_postal: '48001', zona_codigo: '48.01', clientes: { nombre: 'Cliente ficticio A' } },
      { id: 2, cliente_id: 1, nombre: 'Centro ficticio 02', codigo_postal: '48 950', zona_codigo: '48.02.01', clientes: { nombre: 'Cliente ficticio A' } },
      { id: 3, cliente_id: 2, nombre: 'Centro ficticio 03', codigo_postal: '20001', zona_codigo: '20.01', clientes: { nombre: 'Cliente ficticio B' } },
      // Código de 4 cifras (la hoja de cálculo quitó el cero) → 01001 → Araba/Álava. El campo provincia NO se usa.
      { id: 4, cliente_id: 3, nombre: 'Centro ficticio 04', codigo_postal: '1001', zona_codigo: '01.01', clientes: { nombre: 'Cliente ficticio C' } },
      { id: 5, cliente_id: 3, nombre: 'Centro ficticio 05', codigo_postal: '28001', zona_codigo: null, clientes: { nombre: 'Cliente ficticio C' } },
      { id: 6, cliente_id: 2, nombre: 'Centro ficticio 06', codigo_postal: '', zona_codigo: '48.01', clientes: { nombre: 'Cliente ficticio B' } },
    ],
    zonas: [
      { codigo: '48', nombre: 'Provincia ficticia 48' }, { codigo: '48.01', nombre: 'Sector ficticio uno' },
      { codigo: '48.02', nombre: 'Sector ficticio dos' }, { codigo: '20.01', nombre: 'Sector ficticio tres' },
      { codigo: '01.01', nombre: 'Sector ficticio cuatro' },
    ],
    fichas: [
      { id: '9001-01-01', cantidad_prevista: null }, { id: '9001-02-01', cantidad_prevista: 5 }, { id: '9001-03-01', cantidad_prevista: 2 },
      { id: '9001-04-01', cantidad_prevista: null }, { id: '9001-05-01', cantidad_prevista: 0 }, { id: '9001-06-01', cantidad_prevista: null },
    ],
    planEquipos: [
      { plan_id: '9001-01-01', equipo_id: 1 }, { plan_id: '9001-01-01', equipo_id: 2 }, { plan_id: '9001-01-01', equipo_id: 3 },
      { plan_id: '9001-03-01', equipo_id: 4 }, { plan_id: '9001-03-01', equipo_id: 5 }, { plan_id: '9001-03-01', equipo_id: 6 },
      { plan_id: '9001-06-01', equipo_id: 7 },
    ],
    equipos: [
      { id: 1, activo: true }, { id: 2, activo: true }, { id: 3, activo: false }, { id: 4, activo: true }, { id: 5, activo: true },
      { id: 6, activo: true }, { id: 7, activo: true },
    ],
    albaranes: [
      { plan_id: '9001-01-01', fecha: '2026-03-12', importe: '120.00' },   // más reciente que su pedido → manda
      { plan_id: '9001-02-01', fecha: '2025-11-05', importe: 999 },        // fuera de los 12 meses
      { plan_id: '9001-03-01', fecha: '2026-06-20', importe: 60 },         // semestral → 120 al año
      { plan_id: '9001-04-01', fecha: '2026-01-12', importe: 0 },          // a cero: no cuenta
      { plan_id: '9001-04-01', fecha: '2026-02-01', importe: -30 },        // abono: no cuenta
      { plan_id: '9001-05-01', fecha: '2026-05-01', importe: 50 },         // sin periodicidad → sin importe
    ],
    trabajos: [
      { id: 10, plan_id: '9001-01-01', abierto_en: '2026-02-20T09:00:00+00:00' },
      { id: 11, plan_id: '9001-02-01', abierto_en: '2026-12-01T09:00:00+00:00' },
    ],
    lineas: [
      { trabajo_id: 10, cantidad_centesimas: 200, pvp_centimos: 5000 },   // 2 × 50 € = 100 €
      { trabajo_id: 11, cantidad_centesimas: 100, pvp_centimos: 8000 },   // 1 × 80 €
    ],
    // Cumplido por servicios (2026): tocaban 6 (01:1, 02:1, 03 semestral:2, 04:1, 06:1; 05 sin periodicidad no cuenta) y
    // se hicieron 3 (01:1, 03:1, 04: 2 pero cuenta 1, lo que tocaba) → 50 %.
    servicios: [
      { plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', resultado: 'REALIZADO', fecha: '2026-03-10', fecha_renovacion: '2026-03-10', anulado: false },
      { plan_id: '9001-02-01', tipo: 'MANTENIMIENTO', resultado: 'REALIZADO', fecha: '2025-11-01', fecha_renovacion: null, anulado: false },
      { plan_id: '9001-02-01', tipo: 'MANTENIMIENTO', resultado: 'REALIZADO', fecha: '2026-05-01', fecha_renovacion: '2026-05-01', anulado: true },  // anulado
      { plan_id: '9001-02-01', tipo: 'REPARACION', resultado: 'REALIZADO', fecha: '2026-06-01', fecha_renovacion: null, anulado: false },        // reparación
      { plan_id: '9001-02-01', tipo: 'MANTENIMIENTO', resultado: 'PARCIAL', fecha: '2026-09-01', fecha_renovacion: null, anulado: false },        // parcial
      { plan_id: '9001-03-01', tipo: 'MANTENIMIENTO', resultado: 'REALIZADO', fecha: '2025-12-15', fecha_renovacion: '2025-12-20', anulado: false },
      { plan_id: '9001-03-01', tipo: 'MANTENIMIENTO', resultado: 'REALIZADO', fecha: '2026-06-15', fecha_renovacion: '2026-06-15', anulado: false },
      // Empezado en 2025 y terminado (renueva) en 2026: cuenta en 2026.
      { plan_id: '9001-04-01', tipo: 'MANTENIMIENTO', resultado: 'REALIZADO', fecha: '2025-12-28', fecha_renovacion: '2026-01-10', anulado: false },
      { plan_id: '9001-04-01', tipo: 'MANTENIMIENTO', resultado: 'REALIZADO', fecha: '2026-07-01', fecha_renovacion: '2026-07-01', anulado: false },
      { plan_id: '9001-06-01', tipo: 'MANTENIMIENTO', resultado: 'REALIZADO', fecha: '2025-12-30', fecha_renovacion: '2025-12-30', anulado: false },
      // A RECUPERAR: no es plan activo.
      { plan_id: '9001-07-01', tipo: 'MANTENIMIENTO', resultado: 'REALIZADO', fecha: '2026-02-01', fecha_renovacion: '2026-02-01', anulado: false },
    ],
  }
}

/** Las mismas filas, como tablas para el cliente de Supabase de mentira (con extras que la lectura debe descartar). */
export function tablasMapaFicticias(): Record<string, Record<string, unknown>[]> {
  const d = datosMapaFicticios()
  return {
    v_vencimientos: d.planes,
    centros: d.centros,
    zonas: d.zonas,
    planes: d.fichas,
    plan_equipos: [
      ...d.planEquipos.map((x, i) => ({ id: i + 1, ...x, baja_en: null })),
      { id: 99, plan_id: '9001-02-01', equipo_id: 1, baja_en: '2026-01-01' },   // dado de baja en el plan: no cuenta
    ],
    equipos: d.equipos,
    albaranes: [...d.albaranes.map((a, i) => ({ id: i + 1, ...a })), { id: 50, plan_id: null, fecha: '2026-10-01', importe: 500 }],
    trabajos: [
      ...d.trabajos.map((t) => ({ ...t, tipo: 'MANTENIMIENTO', estado: 'CERRADO' })),
      // Reparación y anulado: no son el pedido del plan.
      { id: 12, plan_id: '9001-04-01', abierto_en: '2026-06-01T09:00:00+00:00', tipo: 'REPARACION', estado: 'CERRADO' },
      { id: 13, plan_id: '9001-06-01', abierto_en: '2026-06-01T09:00:00+00:00', tipo: 'MANTENIMIENTO', estado: 'ANULADO' },
    ],
    servicios: (d.servicios ?? []).map((x, i) => ({ id: i + 1, ...x })),
    pedido_lineas: [
      ...d.lineas.map((l, i) => ({ id: i + 1, ...l, anulada: false })),
      { id: 20, trabajo_id: 12, cantidad_centesimas: 100, pvp_centimos: 40000, anulada: false },
      { id: 21, trabajo_id: 13, cantidad_centesimas: 100, pvp_centimos: 40000, anulada: false },
      { id: 22, trabajo_id: 11, cantidad_centesimas: 100, pvp_centimos: 99900, anulada: true },
    ],
  }
}
