// Una lectura de solo consulta para pantallas que juntan varias: cada una va por su lado y, si falla, se dice cuál. Al volver a
// leer se conserva lo que había hasta que llega lo nuevo (en el móvil, sin parpadeos). Repositorio público: sin datos.
import { useEffect, useRef, useState } from 'react'

export type Leido<T> = { datos: T | null; error: string | null; leyendo: boolean }

/** `clave`: al cambiar, se empieza de cero (otro día, otra cuenta). `vez`: al cambiar, se vuelve a leer sin vaciar. */
export function useLeer<T>(leer: () => Promise<T>, clave: string, vez: number): Leido<T> {
  const [l, setL] = useState<Leido<T> & { clave: string }>({ datos: null, error: null, leyendo: true, clave })
  const fn = useRef(leer)
  fn.current = leer
  useEffect(() => {
    let vivo = true
    setL((x) => (x.clave === clave ? { ...x, leyendo: true } : { datos: null, error: null, leyendo: true, clave }))
    fn.current()
      .then((datos) => { if (vivo) setL({ datos, error: null, leyendo: false, clave }) })
      .catch((e: Error) => { if (vivo) setL((x) => ({ ...x, error: e.message || 'error desconocido', leyendo: false })) })
    return () => { vivo = false }
  }, [clave, vez])
  return l.clave === clave ? l : { datos: null, error: null, leyendo: true }
}
