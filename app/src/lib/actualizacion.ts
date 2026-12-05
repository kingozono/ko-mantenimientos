// Comprobación de versión nueva de la app (PWA). El navegador solo mira si hay service worker nuevo
// al navegar a la página; una pestaña abierta durante días (como el móvil del técnico) nunca se enteraba.
// Aquí se le pide mirar cada cierto tiempo y cada vez que la pestaña vuelve a estar a la vista. No recarga
// nada: si hay versión nueva, sale el aviso «Hay una versión nueva» y decide la persona.
// Repositorio público: sin datos.

export const INTERVALO_COMPROBACION_MS = 30 * 60 * 1000

type Registro = { update: () => Promise<unknown> }
type Entorno = { visibilityState: string; addEventListener: (t: 'visibilitychange', f: () => void) => void; removeEventListener: (t: 'visibilitychange', f: () => void) => void }

/** Devuelve una función que cancela la comprobación periódica. Sin conexión no se intenta. */
export function programarComprobacion(
  registro: Registro, doc: Entorno, enLinea: () => boolean = () => navigator.onLine, cada = INTERVALO_COMPROBACION_MS,
): () => void {
  const mirar = () => {
    if (!enLinea()) return
    registro.update().catch(() => { /* sin respuesta: se intentará en la próxima */ })
  }
  const alVolver = () => { if (doc.visibilityState === 'visible') mirar() }
  const temporizador = setInterval(mirar, cada)
  doc.addEventListener('visibilitychange', alVolver)
  return () => { clearInterval(temporizador); doc.removeEventListener('visibilitychange', alVolver) }
}
