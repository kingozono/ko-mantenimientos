// Mes de recuperación (Adenda 01, #363): pruebas de aceptación preparadas. Sin desarrollo autorizado todavía
// (análisis en docs/ANALISIS_MES_RECUPERACION.md). Al desarrollarlo, cada `todo` pasa a ser una prueba real.
import { describe, it } from 'vitest'

describe('Mes de recuperación (pendiente de aprobación y desarrollo)', () => {
  it.todo('vencido sin mes: sigue visible y no se arrastra a otro mes')
  it.todo('vencido de noviembre asignado a enero: sigue vencido, aparece una vez en enero con «Mostrar planes a recuperar»; ocultarlo no borra el mes')
  it.todo('con cita confirmada en febrero prevalece la cita: sin carga doble y con el atraso identificable')
  it.todo('parcial y luego finalización: se resuelve ese ciclo y la asignación no se hereda al siguiente')
  it.todo('asignación por zona: una sola operación; un reintento no duplica')
  it.todo('totales separados (ordinarias, proyecciones, recuperaciones) y total conjunto sin repetir visitas')
  it.todo('cambiar el mes conserva autor, motivo y valor anterior')
  it.todo('permisos: técnico, perfil desactivado y anónimo no asignan; oficina solo lee')
  it.todo('BAJA, CANAL y TRASPASADO siguen fuera por defecto')
})
