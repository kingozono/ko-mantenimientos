// Bandeja «Equipos por revisar» (#152): casos que la base de datos no resuelve sola. Oficina los ve;
// administración decide (unir conservando el historial, confirmar o deshacer un cambio de centro,
// o cerrar el caso). Repositorio público: sin datos.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, NavLink } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Insignia } from '../componentes/ui/Piezas'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import {
  TEXTO_TIPO, detectarDuplicados, equiposDelCentro, leerCasos, resolver, textoCentro, textoEquipo,
  type Caso, type Decision, type EquipoCaso,
} from '../lib/equiposRevision'

/** Pestañas de «Revisar»: centros (dirección y zona) y equipos (#152). */
export function PestanasRevisar() {
  return (
    <nav className="pestanas" aria-label="Qué revisar">
      <NavLink to="/centros-revisar">Centros</NavLink>
      <NavLink to="/equipos-revisar">Equipos</NavLink>
    </nav>
  )
}

export function EquiposRevisar({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const admin = perfil.rol === 'administracion'
  const [casos, setCasos] = useState<Caso[] | null>(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [recarga, setRecarga] = useState(0)
  const [buscando, setBuscando] = useState(false)
  const claveBuscar = useRef(new ClaveGuardado())

  useEffect(() => {
    let vivo = true
    leerCasos(cliente).then((c) => { if (vivo) { setCasos(c); setError('') } })
      .catch((e: Error) => { if (vivo) setError(e.message) })
    return () => { vivo = false }
  }, [cliente, recarga])
  const releer = useCallback(() => setRecarga((n) => n + 1), [])

  async function buscar() {
    const clave = claveBuscar.current
    const k = clave.para('buscar')   // el reintento tras un corte reutiliza la clave
    setBuscando(true)
    setAviso('')
    const r = await detectarDuplicados(cliente, perfil.id, k)
    setBuscando(false)
    if (r.error) {
      if (esRechazoDefinitivo(r)) clave.olvidar()
      setError(textoError(r))
      return
    }
    clave.olvidar()
    const n = Number(r.data ?? 0)
    setAviso(n === 0 ? 'No hay duplicados nuevos.' : n === 1 ? '1 caso nuevo.' : `${n} casos nuevos.`)
    releer()
  }

  return (
    <section className="equipos-revisar">
      <PestanasRevisar />
      <div className="titulo-con-accion">
        <TituloSeccion etiqueta="Identidad de equipos" titulo="Equipos por revisar"
          sub={admin ? 'Decide cada caso. Unir conserva el historial de los dos equipos.' : 'Los decide administración.'} />
        {admin && <button className="secundario" disabled={buscando} onClick={() => void buscar()}>
          {buscando ? 'Buscando…' : 'Buscar duplicados'}</button>}
      </div>
      {aviso && <p role="status">{aviso}</p>}
      {error ? <p className="error" role="alert">{error}</p>
        : casos === null ? <p className="suave">Cargando…</p>
        : casos.length === 0 ? <p>No hay equipos por revisar.</p>
        : (
          <ul className="lista-casos" aria-label="Casos pendientes">
            {casos.map((c) => (
              <CasoEquipo key={c.id} caso={c} cliente={cliente} perfil={perfil} admin={admin}
                alResolver={(texto) => { setAviso(texto); releer() }} />
            ))}
          </ul>
        )}
    </section>
  )
}

type Accion = { decision: Decision; destino?: number; texto: string }

function CasoEquipo({ caso, cliente, perfil, admin, alResolver }: {
  caso: Caso; cliente: SupabaseClient; perfil: Perfil; admin: boolean; alResolver: (texto: string) => void
}) {
  const [accion, setAccion] = useState<Accion | null>(null)
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [delCentro, setDelCentro] = useState<EquipoCaso[] | null>(null)
  const clave = useRef(new ClaveGuardado())
  const e = caso.equipo
  const o = caso.otro

  async function verDelCentro() {
    if (!e?.centro_id) return
    setError('')
    try {
      setDelCentro(await equiposDelCentro(cliente, e.centro_id, e.id))
    } catch (x) {
      setError((x as Error).message)
    }
  }

  async function confirmar(ev: FormEvent) {
    ev.preventDefault()
    if (!accion || !motivo.trim() || ocupado) return
    const k = clave.current.para(JSON.stringify([caso.id, accion.decision, accion.destino ?? null, motivo.trim()]))
    setOcupado(true)
    setError('')
    const r = await resolver(cliente, perfil.id, k, caso.id, accion.decision, motivo, accion.destino)
    setOcupado(false)
    if (r.error) {
      if (esRechazoDefinitivo(r)) clave.current.olvidar()
      setError(textoError(r))
      return
    }
    clave.current.olvidar()
    alResolver(`Caso resuelto: ${accion.texto}.`)
  }

  const elegir = (a: Accion) => { setAccion(a); setError('') }
  const etiqueta = `${TEXTO_TIPO[caso.tipo]}: ${textoEquipo(e)}`

  return (
    <li className="bloque caso-equipo" aria-label={etiqueta}>
      <p><Insignia tono={caso.tipo === 'MOVIMIENTO' ? 'info' : 'aviso'}>{TEXTO_TIPO[caso.tipo]}</Insignia></p>
      {caso.tipo === 'DUPLICADO' ? (
        <ol className="pareja">
          <li><Link to={`/datos/equipos/${caso.equipo_id}`}>{textoEquipo(e)}</Link> <span className="suave pequeno">· {textoCentro(e?.centros ?? null)} · nº {caso.equipo_id}</span></li>
          <li><Link to={`/datos/equipos/${caso.otro_equipo_id}`}>{textoEquipo(o)}</Link> <span className="suave pequeno">· {textoCentro(o?.centros ?? null)} · nº {caso.otro_equipo_id}</span></li>
        </ol>
      ) : (
        <p><Link to={`/datos/equipos/${caso.equipo_id}`}>{textoEquipo(e)}</Link>
          {caso.tipo === 'SIN_IDENTIDAD' && <span className="suave pequeno"> · {textoCentro(e?.centros ?? null)}</span>}</p>
      )}
      {caso.tipo === 'MOVIMIENTO' && (
        <p className="pequeno">De <strong>{textoCentro(caso.anterior)}</strong> a <strong>{textoCentro(caso.nuevo)}</strong>
          {caso.trabajo_id != null && <> (recogida del trabajo {caso.trabajo_id})</>}.</p>
      )}

      {admin && !accion && (
        <div className="botones">
          {caso.tipo === 'MOVIMIENTO' && <>
            <button onClick={() => elegir({ decision: 'SE_MOVIO', texto: 'el equipo se movió' })}>Confirmar: se movió</button>
            <button className="secundario" onClick={() => elegir({ decision: 'DESHACER_MOVIMIENTO', texto: 'cambio deshecho' })}>Deshacer el cambio</button>
          </>}
          {caso.tipo === 'DUPLICADO' && o && <>
            <button onClick={() => elegir({ decision: 'UNIR', destino: caso.equipo_id, texto: `queda ${textoEquipo(e)} (nº ${caso.equipo_id})` })}>
              Unir: queda el nº {caso.equipo_id}</button>
            <button onClick={() => elegir({ decision: 'UNIR', destino: o.id, texto: `queda ${textoEquipo(o)} (nº ${o.id})` })}>
              Unir: queda el nº {o.id}</button>
            <button className="secundario" onClick={() => elegir({ decision: 'SON_DISTINTOS', texto: 'son distintos' })}>Son distintos</button>
          </>}
          {caso.tipo === 'SIN_IDENTIDAD' && <>
            <button onClick={() => void verDelCentro()} disabled={!e?.centro_id}>Es otro equipo del centro…</button>
            <button className="secundario" onClick={() => elegir({ decision: 'SON_DISTINTOS', texto: 'caso cerrado' })}>Cerrar: ya está bien</button>
          </>}
        </div>
      )}
      {admin && !accion && delCentro && (
        delCentro.length === 0 ? <p className="suave pequeno">No hay otros equipos activos en el centro.</p> : (
          <ul className="lista-conocidos" aria-label="Otros equipos del centro">
            {delCentro.map((d) => (
              <li key={d.id}><span>{textoEquipo(d)} <span className="suave pequeno">· nº {d.id}</span></span>
                <button className="secundario" onClick={() => elegir({ decision: 'UNIR', destino: d.id, texto: `unido a ${textoEquipo(d)}` })}>
                  Es este</button></li>
            ))}
          </ul>
        ))}
      {caso.tipo === 'DUPLICADO' && admin && !accion && (
        <p className="suave pequeno">«Son distintos» solo se admite después de corregir el modelo o el número de serie de uno de los dos.</p>
      )}

      {accion && (
        <form onSubmit={(ev) => void confirmar(ev)} aria-label={`Confirmar: ${accion.texto}`}>
          <p><strong>{accion.texto.charAt(0).toUpperCase() + accion.texto.slice(1)}</strong></p>
          <label className="campo">Motivo
            <input value={motivo} onChange={(ev) => setMotivo(ev.target.value)} disabled={ocupado} />
          </label>
          <div className="botones">
            <button type="submit" disabled={ocupado || !motivo.trim()}>{ocupado ? 'Guardando…' : 'Confirmar'}</button>
            <button type="button" className="secundario" disabled={ocupado}
              onClick={() => { setAccion(null); clave.current.olvidar(); setError('') }}>Cancelar</button>
          </div>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </li>
  )
}
