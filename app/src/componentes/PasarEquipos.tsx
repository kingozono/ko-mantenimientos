// «Pasar equipos a otro trabajo» (propuesta aprobada por administración el 01/01/2027). Oficina y administración, en la ficha del
// trabajo: se marcan los equipos, se elige a dónde van y se confirma viendo lo que cambia. El equipo no sale del taller.
import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { esYaAbierto, textoYaAbierto } from '../lib/nuevoTrabajo'
import { destinosDe, equiposPasables, leerDestinos, pasarEquipos, type Destino, type Pases } from '../lib/pasarEquipos'
import type { FilaParaTerminar } from '../lib/terminarTrabajo'
import { codigoTrabajo } from '../lib/trabajoCodigo'

const NOMBRE = { MANTENIMIENTO: 'Mantenimiento', MTP: 'Mantenimiento puntual', REPARACION: 'Reparación' } as const
const plan = (d: Destino, suyo: string | null) => (d.planId ? `plan ${d.planId}${d.planId === suyo ? ' (el mismo)' : ''}` : 'sin plan')
const textoDestino = (d: Destino, suyo: string | null) => d.clase === 'existente'
  ? `${codigoTrabajo(d.trabajoId)} · ${NOMBRE[d.tipo]}, ${plan(d, suyo)}`
  : `Abrir ${d.tipo === 'REPARACION' ? 'una reparación nueva' : d.tipo === 'MTP' ? 'un mantenimiento puntual nuevo' : 'un mantenimiento nuevo'}${d.tipo === 'MTP' ? '' : `, ${plan(d, suyo)}`}`
const cuantos = (n: number) => `${n} ${n === 1 ? 'equipo' : 'equipos'}`

export function PasarEquipos({ cliente, usuarioId, trabajo: t, filas, alPasar }: {
  cliente: SupabaseClient
  usuarioId: string
  trabajo: { id: number; tipo: string; plan_id: string | null; donde_se_hace: string }
  filas: FilaParaTerminar[] | null | undefined
  alPasar: () => void
}) {
  const [abierto, setAbierto] = useState(false)
  const [destinos, setDestinos] = useState<Destino[] | null>(null)
  const [fallo, setFallo] = useState<string | null>(null)
  const [elegidos, setElegidos] = useState<ReadonlySet<number>>(new Set())
  const [a, setA] = useState('')
  const [confirmar, setConfirmar] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Abre trabajos: con un envío sin confirmar no se puede mandar otro distinto.
  const clave = useRef(new ClaveGuardado(undefined, { bloquear: true }))
  const { equipos, sinIdentificar } = equiposPasables(filas ?? [], t.donde_se_hace)
  if (destinosDe(t.tipo).length === 0 || equipos.length === 0) return null

  const leer = async () => {
    setDestinos(null)
    setFallo(null)
    try {
      const l = await leerDestinos(cliente, t.id)
      setDestinos(l)
      setA((x) => (l.some((d) => d.clave === x) ? x : l.length === 1 ? l[0].clave : ''))
    } catch (e) { setFallo((e as Error).message) }
  }
  const abrir = () => {
    setAbierto(true)
    setElegidos(new Set(equipos.length === 1 ? [equipos[0].id] : []))
    void leer()
  }
  const destino = destinos?.find((d) => d.clave === a) ?? null
  const van = equipos.filter((e) => elegidos.has(e.id))

  const enviar = async (ev: FormEvent) => {
    ev.preventDefault()
    if (!destino || van.length === 0) return
    if (!confirmar) { setError(null); setConfirmar(true); return }
    const ids = van.map((e) => e.id).sort((x, y) => x - y)
    let k: string
    try { k = clave.current.para(JSON.stringify([t.id, destino.clave, ids])) } catch (e) { setError((e as Error).message); return }
    setOcupado(true)
    setError(null)
    const r = await pasarEquipos(cliente, usuarioId, k, t.id, destino, ids)
    setOcupado(false)
    if (!r.error) { clave.current.olvidar(); setAbierto(false); setConfirmar(false); alPasar(); return }
    if (esYaAbierto(r)) { clave.current.olvidar(); setError(textoYaAbierto()); setConfirmar(false); void leer(); return }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  if (!abierto) return <div className="fv-pasar"><button type="button" className="secundario" onClick={abrir}>Pasar equipos a otro trabajo</button></div>
  const codigo = codigoTrabajo(t.id)
  return (
    <form className="fv-pasar" onSubmit={enviar} aria-label={`Pasar equipos de ${codigo} a otro trabajo`}>
      <h3>Pasar equipos a otro trabajo</h3>
      {confirmar && destino ? (
        <>
          <p><strong>{cuantos(van.length)}</strong> {van.length === 1 ? 'pasa' : 'pasan'} de {codigo} a <strong>{textoDestino(destino, t.plan_id).replace(/^Abrir /, '')}</strong>.</p>
          <ul>
            {van.map((e) => <li key={e.id}>{e.texto}</li>)}
          </ul>
          <ul className="suave pequeno">
            <li>{van.length === 1 ? 'El equipo sigue' : 'Los equipos siguen'} donde {van.length === 1 ? 'está' : 'están'}. En el otro trabajo {van.length === 1 ? 'queda' : 'quedan'} por hacer{van.some((e) => e.terminado) ? ', aunque aquí conste como terminado' : ''}.</li>
            {t.tipo === 'MANTENIMIENTO' && <li>Lo que pase sin terminar no cuenta como mantenimiento hecho: con eso no se renueva el plan.</li>}
            <li>Si {codigo} ya tiene un pedido generado, saldrá en «Pedidos afectados» para revisarlo.</li>
            <li>Un equipo no puede volver al trabajo del que salió.</li>
          </ul>
        </>
      ) : (
        <>
          <fieldset>
            <legend>¿Qué equipos?</legend>
            {equipos.map((e) => (
              <label className="filtro-casilla" key={e.id}>
                <input type="checkbox" checked={elegidos.has(e.id)}
                  onChange={(ev) => { const s = new Set(elegidos); if (ev.target.checked) s.add(e.id); else s.delete(e.id); setElegidos(s) }} />
                {e.texto}{e.terminado ? ' · terminado' : ''}
              </label>
            ))}
            {sinIdentificar > 0 && <p className="suave pequeno">{cuantos(sinIdentificar)} sin identificar: para pasarlos, identifícalos antes en <Link to={`/trabajos/${t.id}/recogida`}>Recogida e identificación</Link>.</p>}
          </fieldset>
          <fieldset>
            <legend>¿A qué trabajo?</legend>
            {fallo ? <p className="error" role="alert">No se han podido leer los trabajos del centro: {fallo} <button type="button" className="secundario" onClick={() => void leer()}>Reintentar</button></p>
              : !destinos ? <p className="suave">Leyendo los trabajos de este centro…</p>
              : destinos.length === 0 ? <p className="suave">Este centro no tiene ningún trabajo ni plan al que pasarlos.</p>
              : destinos.map((d) => (
                <label className="filtro-casilla" key={d.clave}>
                  <input type="radio" name={`destino-${t.id}`} checked={a === d.clave} onChange={() => setA(d.clave)} />{textoDestino(d, t.plan_id)}
                </label>
              ))}
          </fieldset>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <span className="botones">
        <button type="submit" disabled={ocupado || !destino || van.length === 0}>{ocupado ? 'Pasando…' : confirmar ? 'Sí, pasar' : 'Seguir'}</button>
        <button type="button" className="secundario" disabled={ocupado}
          onClick={() => { setError(null); if (confirmar) setConfirmar(false); else setAbierto(false) }}>{confirmar ? 'Volver' : 'Cancelar'}</button>
      </span>
    </form>
  )
}

/** De dónde vienen y a dónde han ido los equipos de este trabajo, con enlace al otro. */
export function EquiposPasados({ pases }: { pases: Pases | null }) {
  if (!pases || pases.a.length + pases.de.length === 0) return null
  return (
    <ul className="fv-pases">
      {pases.a.map((p) => <li key={`a${p.trabajoId}`}>{cuantos(p.equipos)} {p.equipos === 1 ? 'ha pasado' : 'han pasado'} a <Link to={`/trabajos/${p.trabajoId}`}>{codigoTrabajo(p.trabajoId)}</Link></li>)}
      {pases.de.map((p) => <li key={`d${p.trabajoId}`}>{cuantos(p.equipos)} {p.equipos === 1 ? 'viene' : 'vienen'} de <Link to={`/trabajos/${p.trabajoId}`}>{codigoTrabajo(p.trabajoId)}</Link></li>)}
    </ul>
  )
}
