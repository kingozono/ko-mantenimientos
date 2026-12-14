// #322 · P1 de R13 sobre 38136e1: el servidor acredita ENCARGO solo si el texto firmado es idéntico a la cláusula de
// renovación que enseña el móvil. Esta prueba impide que las dos copias se separen sin que se note.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { TEXTO_RECOGIDA_MANTENIMIENTO, textoAcreditado } from './FirmaCliente'

const migracion = readFileSync(resolve(__dirname, '../../../supabase/migrations/20261213050000_justificantes.sql'), 'utf8')

describe('#322 · cláusula de renovación (ENCARGO)', () => {
  it('la cláusula del móvil es exactamente la que reconoce el servidor', () => {
    expect(migracion).toContain(`v_clausula constant text := '${TEXTO_RECOGIDA_MANTENIMIENTO.replaceAll("'", "''")}';`)
  })
  it('el texto general de recuperación no es la cláusula (no acredita ENCARGO)', () => {
    expect(textoAcreditado('Recogida')).not.toBe(TEXTO_RECOGIDA_MANTENIMIENTO)
  })
})
