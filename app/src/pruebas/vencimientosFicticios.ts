// Planes ficticios (cliente 9001) con la forma de v_vencimientos. Sin datos reales.
import type { FilaVista } from '../lib/vencimientos'

const base = { situacion: 'ACTIVO', reclama: false, ultimo_servicio_vigente: '2025-12-01' }
export const VISTA: FilaVista[] = [
  { ...base, plan_id: '9001-01-01', centro_id: 1, vencimiento: '2026-12-15', dias: 13, estado: 'PRÓXIMO', prioridad: 'P2' },
  { ...base, plan_id: '9001-01-02', centro_id: 1, vencimiento: '2026-09-30', dias: -63, estado: 'VENCIDO', prioridad: 'P1' },
  { ...base, plan_id: '9001-02-01', centro_id: 2, vencimiento: null, dias: null, estado: 'FALTA FECHA', prioridad: null, ultimo_servicio_vigente: null },
  { ...base, plan_id: '9001-02-02', centro_id: 2, vencimiento: '2027-05-01', dias: 150, estado: 'AL DÍA', prioridad: null },
  { ...base, plan_id: '9001-03-01', centro_id: 3, vencimiento: '2026-11-01', dias: -31, estado: 'PARCIAL — COMPLETAR', prioridad: 'P1', reclama: true },
  { ...base, plan_id: '9001-03-02', centro_id: 3, vencimiento: '2026-12-01', dias: -1, estado: 'VENCIDO', prioridad: 'P3', situacion: 'A RECUPERAR' },
]
export const CENTROS = [
  { id: 1, nombre: 'Centro ficticio 01', poblacion: 'Municipio A', zona_codigo: '48.01.02', clientes: { nombre: 'Cliente ficticio' } },
  { id: 2, nombre: 'Centro ficticio 02', poblacion: 'Municipio B', zona_codigo: '48.02', clientes: { nombre: 'Cliente ficticio' } },
  { id: 3, nombre: 'Centro ficticio 03', poblacion: 'Municipio Ñ', zona_codigo: null, clientes: { nombre: 'Cliente ficticio' } },
]
export const ZONAS = [
  { codigo: '48.01', nombre: 'Zona ficticia uno' },
  { codigo: '48.02', nombre: 'Zona ficticia dos' },
]
