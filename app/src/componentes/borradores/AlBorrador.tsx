// Planes SAT · añadir cambios de fecha a un borrador (23/12/2026). Lo usan «Mover a…», el arrastre, las sugerencias, la
// selección de la lista y la propuesta por zonas. Añadir NO mueve ningún plan. Repositorio público: sin datos.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../../lib/sesion'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../../lib/escritura'
import { esCambioAjeno } from '../../lib/datosMaestros'
import {
  anadirFilas, crearBorrador, leerBorradores, leerEnBorrador, nombreMes, plural, type Borrador, type EnBorrador, type FilaNueva,
} from '../../lib/borradorPlanes'

/** Lo que comparten las pantallas de Planes SAT sobre los borradores. */
export type Borradores = {
  /** null: leyendo; false: la base aún no los tiene (o no son para este perfil); true: se ofrecen. */
  disponible: boolean | null
  error: string | null
  todos: Borrador[]
  abiertos: Borrador[]
  enBorrador: Map<string, EnBorrador>
  /** El último borrador usado: el siguiente plan se propone para el mismo. */
  elegido: number | null
  elegir: (id: number | null) => void
  recargar: () => void
  /** Lo último que se añadió, para decirlo en la pantalla cuando el diálogo ya se ha cerrado. */
  aviso: { id: number; nombre: string; planes: number } | null
  avisar: (a: Borradores['aviso']) => void
  quien: { cliente: SupabaseClient; usuarioId: string }
  esAdmin: boolean
}

export function useBorradores(cliente: SupabaseClient, perfil?: Perfil): Borradores | null {
  const prepara = perfil?.rol === 'administracion' || perfil?.rol === 'oficina'
  const [estado, setEstado] = useState<Pick<Borradores, 'disponible' | 'error' | 'todos' | 'enBorrador'>>({ disponible: null, error: null, todos: [], enBorrador: new Map() })
  const [elegido, elegir] = useState<number | null>(null)
  const [aviso, avisar] = useState<Borradores['aviso']>(null)
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!prepara) return
    let vivo = true
    leerBorradores(cliente).then(async (todos) => {
      const enBorrador = await leerEnBorrador(cliente, (todos ?? []).filter((b) => b.estado === 'BORRADOR').map((b) => b.id))
      if (vivo) setEstado({ disponible: todos !== undefined, error: null, todos: todos ?? [], enBorrador })
    }).catch((e: Error) => { if (vivo) setEstado((x) => ({ ...x, disponible: x.disponible ?? false, error: e.message })) })
    return () => { vivo = false }
  }, [cliente, prepara, n])
  if (!prepara || !perfil) return null
  return {
    ...estado, abiertos: estado.todos.filter((b) => b.estado === 'BORRADOR'), elegido, elegir, aviso, avisar,
    recargar: () => setN((x) => x + 1), quien: { cliente, usuarioId: perfil.id }, esAdmin: perfil.rol === 'administracion',
  }
}

export const rutaBorrador = (id?: number) => `/vencimientos?vista=borradores${id ? `&borrador=${id}` : ''}`

/** «Añadido a «Rutas enero»: ningún plan ha cambiado todavía», con el enlace para revisarlo. */
export function AvisoAnadido({ borradores: b }: { borradores: Borradores | null }) {
  if (!b?.aviso) return null
  return (
    <p className="aviso-borrador" role="status">
      <span>{plural(b.aviso.planes, 'plan añadido', 'planes añadidos')} a «{b.aviso.nombre}». <strong>Ningún plan ha cambiado de fecha todavía.</strong></span>
      <Link to={rutaBorrador(b.aviso.id)}>Revisar el borrador</Link>
      <button type="button" className="enlace" onClick={() => b.avisar(null)}>Ocultar</button>
    </p>
  )
}

/**
 * Elegir el borrador (o ponerle nombre a uno nuevo) y «Añadir al borrador». `otras`: las acciones secundarias, al lado.
 */
export function AlBorrador({ borradores: b, filas, bloqueado = false, alTerminar, otras }: {
  borradores: Borradores; filas: FilaNueva[]; bloqueado?: boolean; alTerminar: () => void; otras?: ReactNode
}) {
  const id = useId()
  const inicial = b.abiertos.find((x) => x.id === b.elegido) ?? b.abiertos[0]
  const [destino, setDestino] = useState<number | 'nuevo'>(inicial?.id ?? 'nuevo')
  const [nombre, setNombre] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const claveCrear = useRef(new ClaveGuardado())
  const claveAnadir = useRef(new ClaveGuardado())
  // Nombre de partida, editable: «Rutas enero de 2027».
  const primera = filas.map((f) => f.fecha).filter((f) => /^\d{4}-\d{2}-\d{2}$/.test(f)).sort()[0]
  const texto = nombre ?? (primera ? `Rutas ${nombreMes(primera.slice(0, 7))}` : '')
  const nuevo = destino === 'nuevo' || !b.abiertos.some((x) => x.id === destino)

  async function anadir() {
    setOcupado(true); setError(null)
    try {
      let borrador = nuevo ? null : (destino as number)
      let comoSeLlama = b.abiertos.find((x) => x.id === borrador)?.nombre ?? texto.trim()
      if (borrador == null) {
        const r = await crearBorrador(b.quien, claveCrear.current.para(texto.trim()), texto)
        if (r.error) { if (esRechazoDefinitivo(r)) claveCrear.current.olvidar(); setError(textoError(r)); return }
        borrador = Number(r.data); comoSeLlama = texto.trim()
      }
      const r = await anadirFilas(b.quien, claveAnadir.current.para(JSON.stringify([borrador, filas])), borrador, filas)
      if (r.error) {
        // El borrador nuevo ya existe: al volver a pulsar se usa ese, no se crea otro (y hasta que se lea, su clave responde lo mismo).
        if (nuevo) { setDestino(borrador); b.recargar() }
        const ajeno = esCambioAjeno(r)
        if (ajeno || esRechazoDefinitivo(r)) claveAnadir.current.olvidar()
        setError(ajeno ? `${r.error.message}. Pulsa «Actualizar» y vuelve a intentarlo.` : textoError(r))
        return
      }
      claveCrear.current.olvidar(); claveAnadir.current.olvidar()
      b.elegir(borrador); b.avisar({ id: borrador, nombre: comoSeLlama, planes: filas.length }); b.recargar()
      alTerminar()
    } finally { setOcupado(false) }
  }

  return (
    <div className="al-borrador">
      <div className="al-borrador-campos">
        {b.abiertos.length > 0 && (
          <label htmlFor={`${id}-d`}>Borrador
            <select id={`${id}-d`} value={nuevo ? 'nuevo' : destino} disabled={ocupado}
              onChange={(e) => setDestino(e.target.value === 'nuevo' ? 'nuevo' : Number(e.target.value))}>
              {b.abiertos.map((x) => <option key={x.id} value={x.id}>{x.nombre} ({x.planes})</option>)}
              <option value="nuevo">Borrador nuevo…</option>
            </select>
          </label>
        )}
        {nuevo && (
          <label htmlFor={`${id}-n`}>Nombre del borrador nuevo
            <input id={`${id}-n`} type="text" maxLength={80} value={texto} disabled={ocupado} onChange={(e) => setNombre(e.target.value)} />
          </label>
        )}
      </div>
      <div className="botones">
        <button type="button" disabled={ocupado || bloqueado || filas.length === 0 || (nuevo && texto.trim().length < 3)} onClick={() => void anadir()}>
          {ocupado ? 'Añadiendo…' : filas.length > 1 ? `Añadir ${filas.length} al borrador` : 'Añadir al borrador'}
        </button>
        {otras}
      </div>
      {error && <p className="error pequeno" role="alert">{error}</p>}
    </div>
  )
}

/** Diálogo sencillo: Esc, «Cancelar» o pulsar fuera lo cierran (salvo si `ocupado`). */
export function Dialogo({ titulo, ocupado = false, ancho = false, clase = '', alCerrar, children }: { titulo: string; ocupado?: boolean; ancho?: boolean; clase?: string; alCerrar: () => void; children: ReactNode }) {
  const id = useId()
  const caja = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null
    caja.current?.focus()
    return () => antes?.focus?.()
  }, [])
  const cerrar = () => { if (!ocupado) alCerrar() }
  return (
    <div className="dialogo-fondo" onMouseDown={(e) => { if (e.target === e.currentTarget) cerrar() }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.stopPropagation(); cerrar() }
        // El tabulador no se sale del diálogo.
        if (e.key === 'Tab' && caja.current) {
          const f = [...caja.current.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled)')]
          if (f.length === 0) return
          if (e.shiftKey && (document.activeElement === f[0] || document.activeElement === caja.current)) { e.preventDefault(); f[f.length - 1].focus() }
          else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus() }
        }
      }}>
      <div ref={caja} tabIndex={-1} className={`dialogo dialogo-borrador${ancho ? ' ancho' : ''}${clase && ` ${clase}`}`} role="dialog" aria-modal="true" aria-labelledby={id}>
        <h2 id={id}>{titulo}</h2>
        {children}
      </div>
    </div>
  )
}
