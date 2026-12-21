// «Actualizar» arriba a la derecha (encargo 3A, decisión del 21/12/2026: menú del móvil del técnico). [C-MÓVIL]
// Cada pantalla sigue leyendo sus datos como siempre: aquí solo se le presta un botón común en la cabecera. La pantalla se
// apunta con `useActualizarEnCabecera(leer, ocupado)`; mientras está montada, el botón de la cabecera llama a SU función de
// leer (la misma que su botón de antes), sin volver a montar la pantalla (no se pierde nada de lo que se esté escribiendo).
// Solo hay botón común donde el Marco lo ofrece (técnico en el móvil); en el resto, la pantalla pinta su propio «Actualizar».
// Una pantalla que no se apunta no tiene botón en la cabecera.
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'

type Accion = { leer: () => void; ocupado: boolean }
type Contexto = { poner: (a: Accion) => () => void }

const Ctx = createContext<Contexto | null>(null)

/** Lo usa el Marco: guarda la acción de la pantalla actual y la ofrece a la cabecera. */
export function useAccionActualizar(): [Accion | null, Contexto] {
  const [accion, setAccion] = useState<Accion | null>(null)
  const ctx = useMemo<Contexto>(() => ({
    poner: (a) => {
      setAccion(a)
      return () => setAccion((antes) => (antes === a ? null : antes))
    },
  }), [])
  return [accion, ctx]
}

export function ProveedorActualizar({ valor, children }: { valor: Contexto | null; children: ReactNode }) {
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}

/**
 * La pantalla presta su lectura al botón de la cabecera. Devuelve `true` si la cabecera tiene el botón (entonces la pantalla
 * no pinta el suyo, para que no salgan dos); `false` si no (PC, oficina, pruebas sin Marco): la pantalla pinta el suyo.
 */
export function useActualizarEnCabecera(leer: () => void, ocupado = false): boolean {
  const ctx = useContext(Ctx)
  const ref = useRef(leer)
  useLayoutEffect(() => { ref.current = leer })
  useEffect(() => {
    if (!ctx) return
    return ctx.poner({ leer: () => ref.current(), ocupado })
  }, [ctx, ocupado])
  return ctx != null
}

/** Botón redondo con la flecha circular. Se anuncia como «Actualizar». */
export function BotonActualizar({ accion }: { accion: Accion }) {
  return (
    <button type="button" className="actualizar-cabecera" onClick={() => accion.leer()} disabled={accion.ocupado}
      aria-label="Actualizar" title="Actualizar">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round"
        strokeLinejoin="round" aria-hidden="true" focusable="false" data-icono="actualizar">
        <path d="M20 12a8 8 0 1 1-2.34-5.66" />
        <path d="M20 4v4.5h-4.5" />
      </svg>
    </button>
  )
}
