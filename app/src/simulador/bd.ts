// Simulador del técnico (#271): Postgres dentro del navegador (PGlite) con las migraciones REALES del
// repositorio y un escenario ficticio. Todo vive en memoria: al cerrar o reiniciar, desaparece.
import type { PGlite } from '@electric-sql/pglite'
import entorno from './entorno.sql?raw'
import { sqlEscenario } from './escenario'

const migraciones = import.meta.glob('../../../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

/** Nombres de las migraciones que se aplican, en orden (para enseñar qué versión se simula). */
export const listaMigraciones = Object.keys(migraciones).sort().map((r) => r.split('/').pop()!)

export async function crearBdSimulada(hoy: string): Promise<PGlite> {
  const { PGlite } = await import('@electric-sql/pglite')
  const db = new PGlite()
  await db.exec(entorno)
  for (const ruta of Object.keys(migraciones).sort()) {
    try { await db.exec(migraciones[ruta]) } catch (e) {
      throw new Error(`No se pudo aplicar ${ruta.split('/').pop()}: ${(e as Error).message}`)
    }
  }
  await db.exec(sqlEscenario(hoy))
  return db
}
