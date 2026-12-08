// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { crearBdSimulada, listaMigraciones } from './bd'

describe('Simulador · base de datos (#271)', () => {
  it('aplica todas las migraciones reales y el escenario ficticio', async () => {
    const db = await crearBdSimulada('2026-12-08')
    expect(listaMigraciones.length).toBeGreaterThan(40)
    const r = await db.query<{ plan_id: string; accion: string }>(
      `select p.plan_id, p.accion from public.paradas p join public.salidas s on s.id = p.salida_id where s.fecha = '2026-12-08' order by p.orden`)
    expect(r.rows.map((x) => `${x.plan_id} ${x.accion}`)).toEqual([
      '9001-01-01 RECOGIDA', '9001-02-01 ENTREGA', '9001-03-01 MANTENIMIENTO_CENTRO', '9001-04-01 RECOGIDA'])
    const te = await db.query<{ situacion: string }>(`select te.situacion from public.trabajo_equipos te join public.trabajos t on t.id = te.trabajo_id where t.plan_id = '9001-02-01'`)
    expect(te.rows.map((x) => x.situacion)).toEqual(['TERMINADO'])
  }, 60000)
})
