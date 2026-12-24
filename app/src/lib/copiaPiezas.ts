// Copia en el móvil de las piezas de cada equipo (24/12/2026): para anotarlas también sin conexión hay que haberlas visto antes con ella.
// Solo de la misma cuenta, las últimas leídas; se borra al cerrar la sesión. Sin precios (la función no los devuelve).
import type { OpcionPieza } from './articulos'

const CLAVE = 'ko-mto-piezas', MAXIMO = 60
type Copia = { usuarioId: string; equipos: { te: number; opciones: OpcionPieza[] }[] }

function leer(usuarioId: string): Copia['equipos'] {
  try {
    const x = JSON.parse(localStorage.getItem(CLAVE) ?? 'null') as Copia | null
    return x && x.usuarioId === usuarioId && Array.isArray(x.equipos) ? x.equipos : []
  } catch { return [] }
}
export function guardarCopiaPiezas(usuarioId: string, te: number, opciones: OpcionPieza[]) {
  const equipos = [{ te, opciones }, ...leer(usuarioId).filter((x) => x.te !== te)].slice(0, MAXIMO)
  try { localStorage.setItem(CLAVE, JSON.stringify({ usuarioId, equipos } satisfies Copia)) } catch { /* sin espacio: no pasa nada */ }
}
export const leerCopiaPiezas = (usuarioId: string, te: number): OpcionPieza[] | null => leer(usuarioId).find((x) => x.te === te)?.opciones ?? null
export function borrarCopiaPiezas() { try { localStorage.removeItem(CLAVE) } catch { /* nada */ } }
