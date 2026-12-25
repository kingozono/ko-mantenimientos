// «Terminado» con el check del equipo (24/12/2026). Las tres pantallas que terminan equipos (Taller, Mantenimiento en el centro y Equipos)
// pasan por aquí: si el equipo tiene check, se abre; si no, se termina como siempre y la base anota por qué no lo hay. [MÓVIL y PC]
//  · Los checks de los equipos de la pantalla se leen al abrirla y se guardan en el móvil: después funciona sin conexión.
//  · Sin conexión y sin copia no se puede enseñar: se dice, y se puede terminar sin check (queda anotado así).
//  · Sin la migración en la base, todo sigue como antes.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useCola } from '../lib/cola/ProveedorCola'
import type { Anotacion } from '../lib/cola/tipos'
import { conLaCola, guardarCopiaChecks, leerChecks, leerCopiaChecks, type CheckDeEquipo, type CheckEnviado, type CopiaCheck } from '../lib/checks'
import { Dialogo } from './borradores/AlBorrador'
import { CheckEquipo } from './CheckEquipo'

export type CheckArg = CheckEnviado | { sin_check: 'SIN_LEER' | 'MODELO_SIN_CHECK' }
export type EquipoATerminar = {
  id: number; nombre: string
  /** Lo anota en la cola. `check` va dentro de la misma anotación; sin él, como siempre. */
  enviar: (check?: CheckArg) => Promise<unknown>
}
type Leido = CopiaCheck | 'sin_funcion' | 'sin_leer'
type Abierto = { equipo: EquipoATerminar; paso: string | null; leido: CopiaCheck | 'sin_leer'; anterior: { nombre: string; check: CheckEnviado } | null; cerrar: (hecho: boolean) => void }

/** Con mala cobertura no se espera: pasado este tiempo vale la copia del móvil. */
const ESPERA_MS = 4000
const conLimite = <T,>(p: Promise<T>) => new Promise<T>((ok, mal) => { const t = setTimeout(() => mal(new Error('sin respuesta')), ESPERA_MS); p.then(ok, mal).finally(() => clearTimeout(t)) })

/** «Terminado · Mural ficticio · nº S1 · 9001-01-01 · trabajo 5» → «Mural ficticio · nº S1» */
const nombreDe = (descripcion: string) => { const p = descripcion.split(' · '); return p.slice(1, p[2]?.startsWith('nº ') ? 3 : 2).join(' · ') || 'el equipo anterior' }

function ultimoIgual(anotaciones: Anotacion[], checkId: number | null, menos: number) {
  const a = anotaciones.filter((x) => x.operacion === 'trabajo_equipo_terminar' && x.estado !== 'RECHAZADA' && Number(x.args.trabajo_equipo_id) !== menos
    && Number((x.args.check as CheckEnviado | undefined)?.check_id) === checkId).sort((x, y) => y.orden - x.orden)[0]
  return a ? { nombre: nombreDe(a.descripcion), check: a.args.check as CheckEnviado } : null
}

export function useTerminarConCheck(cliente: SupabaseClient, usuarioId: string, filas: number[]): {
  /** Termina los equipos uno detrás de otro. Devuelve cuántos: menos, si se ha cancelado a medias. */
  terminar: (equipos: EquipoATerminar[]) => Promise<number>
  dialogo: ReactNode
} {
  const { anotaciones } = useCola()
  const cola = useRef(anotaciones); cola.current = anotaciones
  const leidos = useRef(new Map<number, CopiaCheck>())
  const lectura = useRef<Promise<void> | null>(null)
  const ultimo = useRef<{ id: number; nombre: string; check: CheckEnviado } | null>(null)
  const [abierto, setAbierto] = useState<Abierto | null>(null)

  const leer = useCallback(async (ids: number[]): Promise<'sin_funcion' | null> => {
    const leido = Date.now()
    const l = await leerChecks(cliente, ids)
    if (l === null) return 'sin_funcion'
    for (const check of l) leidos.current.set(check.trabajo_equipo_id, { leido, check })
    guardarCopiaChecks(usuarioId, l, leido)
    return null
  }, [cliente, usuarioId])

  // Al abrir la pantalla, al cambiar sus equipos y al volver la conexión. Si falla, se verá al pulsar «Terminado».
  const clave = [...new Set(filas)].sort((a, b) => a - b).join(',')
  useEffect(() => {
    if (!clave) return
    const pedir = () => { lectura.current = leer(clave.split(',').map(Number)).then(() => undefined, () => undefined) }
    pedir()
    window.addEventListener('online', pedir)
    return () => window.removeEventListener('online', pedir)
  }, [clave, leer])

  const datosDe = useCallback(async (id: number): Promise<Leido> => {
    if (!leidos.current.has(id) && lectura.current) await conLimite(lectura.current).catch(() => undefined)
    const ya = leidos.current.get(id)
    if (ya) return ya
    try {
      if (await conLimite(leer([id])) === 'sin_funcion') return 'sin_funcion'
      const x = leidos.current.get(id)
      if (x) return x
    } catch { /* sin conexión o muy lenta: la copia del móvil */ }
    const copia = leerCopiaChecks(usuarioId)
    return copia.equipos.find((c) => c.check.trabajo_equipo_id === id) ?? (copia.disponible ? 'sin_leer' : 'sin_funcion')
  }, [leer, usuarioId])

  const terminar = useCallback(async (equipos: EquipoATerminar[]) => {
    let hechos = 0
    for (const [i, equipo] of equipos.entries()) {
      const leido = await datosDe(equipo.id)
      if (leido === 'sin_funcion') { await equipo.enviar(); hechos++; continue }
      const d = leido === 'sin_leer' ? null : leido.check
      // Sin check: se termina sin preguntar nada. El motivo lo pone la base; aquí solo lo que ella no sabría si cambia antes de llegar.
      if (d?.sin_check) { await equipo.enviar(d.sin_check === 'MODELO_SIN_CHECK' ? { sin_check: 'MODELO_SIN_CHECK' } : undefined); hechos++; continue }
      const reciente = ultimo.current && ultimo.current.id !== equipo.id && ultimo.current.check.check_id === d?.check_id ? ultimo.current : null
      const seguir = await new Promise<boolean>((cerrar) => setAbierto({ equipo, leido, cerrar, paso: equipos.length > 1 ? `${i + 1} de ${equipos.length}` : null,
        anterior: d && (reciente ?? ultimoIgual(cola.current, d.check_id, equipo.id)) }))
      setAbierto(null)
      if (!seguir) break
      hechos++
    }
    return hechos
  }, [datosDe])

  const dialogo = abierto && createPortal(
    <Ventana key={`${abierto.equipo.id}-${abierto.leido === 'sin_leer'}`} abierto={abierto} anotaciones={anotaciones} alEnviar={(check) => { ultimo.current = { id: abierto.equipo.id, nombre: abierto.equipo.nombre, check } }}
      alReintentar={async () => { const leido = await datosDe(abierto.equipo.id); if (leido === 'sin_leer' || leido === 'sin_funcion') return false; setAbierto({ ...abierto, leido }); return true }} />, document.body)
  return { terminar, dialogo }
}

function Ventana({ abierto: a, anotaciones, alEnviar, alReintentar }: { abierto: Abierto; anotaciones: Anotacion[]; alEnviar: (c: CheckEnviado) => void; alReintentar: () => Promise<boolean> }) {
  const [ocupado, setOcupado] = useState(false)
  const [tocado, setTocado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const enviar = async (check: CheckArg) => {
    setOcupado(true); setError(null)
    try { await a.equipo.enviar(check); if ('check_id' in check) alEnviar(check); a.cerrar(true) } catch (e) { setError((e as Error).message); setOcupado(false) }
  }
  // Lo que había al abrir: si llega algo después, no cambia lo que el técnico está viendo ni lo que contesta.
  const [datos] = useState<CheckDeEquipo | null>(() => (a.leido === 'sin_leer' ? null : conLaCola(a.leido.check, anotaciones, a.leido.leido)))
  const reintentar = async () => { setOcupado(true); setError(null); if (!await alReintentar()) { setError('Sigue sin conexión.'); setOcupado(false) } }
  return (
    // Con algo contestado, ni Esc ni pulsar fuera lo cierran: solo «Cancelar».
    <Dialogo titulo="Check del equipo" clase="chk-ventana" ocupado={ocupado || tocado} alCerrar={() => a.cerrar(false)}>
      <p className="chk-equipo"><strong>{a.equipo.nombre}</strong>{a.paso && <span className="suave"> · {a.paso}</span>}</p>
      {datos ? <CheckEquipo datos={datos} anterior={a.anterior} ocupado={ocupado} error={error} alTocar={() => setTocado(true)} alTerminar={(c) => void enviar(c)} alCancelar={() => a.cerrar(false)} /> : (
        <div className="chk">
          <p className="chk-nota" role="status">Sin conexión no se puede leer el check de este equipo, y no estaba guardado en este móvil.</p>
          <p>Puedes terminarlo sin check: la oficina verá que falta. Las piezas cambiadas anótalas después en el equipo.</p>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="chk-pie">
            <button type="button" disabled={ocupado} onClick={() => void reintentar()}>Reintentar</button>
            <button type="button" className="secundario" disabled={ocupado} onClick={() => void enviar({ sin_check: 'SIN_LEER' })}>Terminar sin check</button>
            <button type="button" className="secundario" disabled={ocupado} onClick={() => a.cerrar(false)}>Cancelar</button>
          </div>
        </div>
      )}
    </Dialogo>
  )
}
