// Pruebas: la consulta de la parada (`cancelada_en`) tarda en llegar, para probar que la pantalla ya abierta se bloquea en cuanto llega.
// Solo datos ficticios. No toca el resto de tablas.
import { act } from '@testing-library/react'

type ConFrom = { from: (tabla: string) => unknown }

/** Sustituye la lectura de `paradas` por una promesa que se resuelve cuando la prueba llama a lo devuelto. */
export function retrasarParadas(cliente: unknown, id: number): (canceladaEn: string | null) => Promise<void> {
  const c = cliente as ConFrom
  const original = c.from.bind(c)
  let soltar!: (v: { data: unknown; error: null }) => void
  const promesa = new Promise<{ data: unknown; error: null }>((r) => { soltar = r })
  c.from = (tabla: string) => tabla === 'paradas'
    ? { select: () => ({ eq: () => ({ maybeSingle: () => promesa }) }) }
    : original(tabla)
  return async (canceladaEn) => { await act(async () => { soltar({ data: { id, cancelada_en: canceladaEn }, error: null }) }) }
}

/** Ruta guardada en el móvil (la misma clave que usa lib/ruta) con una parada cancelada por la oficina. */
export function guardarRutaConCancelada(usuarioId: string, fecha: string, parada: Record<string, unknown>) {
  localStorage.setItem('ko-mto-ruta', JSON.stringify({ usuarioId, ruta: {
    fecha, salidas: [{ id: 1, estado: 'EN_CURSO', notas: null }], leida_en: new Date().toISOString(),
    paradas: [{ salida_id: 1, orden: 1, plan_id: '9001-01-01', trabajo_id: null, confirmacion: 'CONFIRMADA', cita_hora: null, notas: null,
      cliente: 'Cliente 9001-01', centro: '9001-01-01', direccion: 'Calle de Prueba, 1', telefono: null, telefono_movil: null, contacto: null, equipos: null,
      trabajos: [], ...parada }] } }))
}
