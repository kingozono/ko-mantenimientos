// Configurar → Calendario laboral (administración, 29/12/2026): festivos y cierres de toda la empresa y, encima, los días que no trabaja cada
// persona, sin motivo. Lo ve la oficina; solo administración lo cambia (la base de datos lo exige igualmente). [C-PC]
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { anadirDias, fechaConDia, leerCalendario, noSeTrabaja, quitarDias, semanasDelMes, siguienteLaborable, type DiaNoLaborable } from '../lib/calendario'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { hoyEnEspana } from '../lib/fechas'

type Persona = { id: string; nombre: string }
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
const tramo = (d: DiaNoLaborable) => (d.desde === d.hasta ? fechaConDia(d.desde) : `del ${fechaConDia(d.desde)} al ${fechaConDia(d.hasta)}`)

export function CalendarioLaboral({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const admin = perfil.rol === 'administracion'
  const hoy = hoyEnEspana()
  const [anio, setAnio] = useState(Number(hoy.slice(0, 4)))
  const [persona, setPersona] = useState('')
  const [personas, setPersonas] = useState<Persona[]>([])
  const [lectura, setLectura] = useState<{ dias: DiaNoLaborable[] | null } | { error: string } | undefined>(undefined)
  const [vez, setVez] = useState(0)
  const [aviso, setAviso] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    // Hasta un año después, para decir el siguiente día de trabajo también en diciembre.
    leerCalendario(cliente, `${anio}-01-01`, `${anio + 1}-12-31`)
      .then((dias) => { if (vivo) setLectura({ dias }) }).catch((e: Error) => { if (vivo) setLectura({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, anio, vez])
  useEffect(() => {
    let vivo = true
    cliente.from('usuarios').select('id, nombre').eq('activo', true).order('nombre')
      .then(({ data }) => { if (vivo) setPersonas((data ?? []) as Persona[]) })
    return () => { vivo = false }
  }, [cliente])

  const dias = lectura && 'dias' in lectura ? lectura.dias : null
  const quien = persona || null
  const nombre = personas.find((p) => p.id === persona)?.nombre ?? null
  const delAnio = (dias ?? []).filter((d) => d.desde <= `${anio}-12-31` && d.hasta >= `${anio}-01-01`)
  const visibles = delAnio.filter((d) => d.persona === null || d.persona === quien)
  const recargar = (t: string) => { setAviso(t); setVez((v) => v + 1) }
  const sig = dias && anio === Number(hoy.slice(0, 4)) ? siguienteLaborable(dias, quien, hoy) : null
  return (
    <section className="fv cal">
      <header className="fv-cabecera">
        <div className="fv-cabecera-arriba">
          <div>
            <p className="fv-etiqueta">Configurar</p>
            <div className="fv-titulo"><h1>Calendario laboral {anio}</h1></div>
            <p className="fv-secundaria">Los días que no se trabaja. La app avisa al preparar una salida en uno de ellos.{admin ? '' : ' Solo lo cambia administración.'}</p>
          </div>
          <div className="cal-mandos">
            <button type="button" className="secundario" onClick={() => setAnio(anio - 1)}>← {anio - 1}</button>
            <button type="button" className="secundario" onClick={() => setAnio(anio + 1)}>{anio + 1} →</button>
            <label className="campo">Ver
              <select value={persona} onChange={(e) => setPersona(e.target.value)}>
                <option value="">Toda la empresa</option>
                {personas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select></label>
          </div>
        </div>
        {sig && <p className="cal-siguiente">{sig === hoy ? 'Hoy se trabaja.' : `Siguiente día de trabajo: ${fechaConDia(sig)}.`}</p>}
      </header>
      {aviso && <p className="aviso-linea" role="status">{aviso}</p>}
      {lectura === undefined ? <p className="suave">Cargando…</p>
        : 'error' in lectura ? <p className="error" role="alert">No se ha podido leer el calendario: {lectura.error} <button type="button" className="secundario" onClick={() => { setLectura(undefined); setVez((v) => v + 1) }}>Reintentar</button></p>
        : dias === null ? <p className="aviso-linea" role="status">El calendario todavía no se puede usar: falta activarlo en la base de datos.</p>
        : (
          <>
            <p className="cal-leyenda"><span className="cal-dia cal-empresa">1</span> Festivo o cierre <span className="cal-dia cal-persona">1</span> No trabaja {nombre ?? '(elige una persona)'} <span className="cal-dia cal-finde">1</span> Fin de semana</p>
            <div className="cal-meses">
              {MESES.map((m, i) => (
                <table key={m} className="cal-mes">
                  <caption>{m}</caption>
                  <thead><tr>{['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => <th key={d} scope="col">{d}</th>)}</tr></thead>
                  <tbody>
                    {semanasDelMes(anio, i + 1).map((s, k) => (
                      <tr key={k}>{s.map((f, j) => {
                        const no = f ? noSeTrabaja(dias, quien, f) : null
                        return <td key={j}>{f && <span className={`cal-dia${no ? ` cal-${no.tipo}` : ''}${f === hoy ? ' cal-hoy' : ''}`} title={no ? no.texto : undefined}>{Number(f.slice(8))}{no && no.tipo !== 'finde' && <span className="solo-lector"> {no.texto}</span>}</span>}</td>
                      })}</tr>
                    ))}
                  </tbody>
                </table>
              ))}
            </div>
            {admin && <FormDias key={persona} cliente={cliente} perfil={perfil} persona={quien} nombrePersona={nombre} alTerminar={recargar} />}
            <section className="fv-tarjeta" aria-label="Días guardados">
              <h2>{nombre ? `Festivos y días que no trabaja ${nombre}` : 'Festivos y cierres'} en {anio}</h2>
              {visibles.length === 0 ? <p className="suave">No hay ninguno guardado en {anio}.</p> : (
                <ul className="cal-lista">
                  {visibles.map((d) => <FilaDia key={d.id} d={d} texto={d.nombre ?? `No trabaja ${nombre ?? ''}`} cliente={cliente} perfil={perfil} admin={admin} alTerminar={recargar} />)}
                </ul>
              )}
            </section>
          </>
        )}
    </section>
  )
}

function FormDias({ cliente, perfil, persona, nombrePersona, alTerminar }: {
  cliente: SupabaseClient; perfil: Perfil; persona: string | null; nombrePersona: string | null; alTerminar: (t: string) => void
}) {
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [nombre, setNombre] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    if (ocupado) return
    setError(null)
    if (!desde) { setError('Falta el primer día.'); return }
    if (hasta && hasta < desde) { setError('El último día es anterior al primero.'); return }
    if (!persona && !nombre.trim()) { setError('Ponle un nombre: Reyes, puente, cierre de agosto…'); return }
    const dias = [{ persona, desde, hasta: hasta || desde, nombre: persona ? null : nombre.trim() }]
    setOcupado(true)
    const r = await anadirDias(cliente, perfil.id, clave.current.para(JSON.stringify(dias)), dias)
    setOcupado(false)
    if (r.error) { if (esRechazoDefinitivo(r)) clave.current.olvidar(); setError(textoError(r)); return }
    clave.current.olvidar()
    setDesde(''); setHasta(''); setNombre('')
    alTerminar(Number(r.data) === 0 ? 'Esos días ya estaban guardados.' : 'Días guardados.')
  }
  return (
    <form className="fv-tarjeta cal-form" onSubmit={(e) => void enviar(e)} aria-label="Añadir días">
      <h2>{persona ? `Añadir días que no trabaja ${nombrePersona ?? ''}` : 'Añadir un festivo o un cierre de toda la empresa'}</h2>
      {persona && <p className="suave pequeno">Solo los días. El motivo no se guarda.</p>}
      <fieldset disabled={ocupado}>
        <label className="campo">Desde *<input type="date" required value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
        <label className="campo">Hasta<input type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} /></label>
        {!persona && <label className="campo crece">Nombre *<input value={nombre} maxLength={80} onChange={(e) => setNombre(e.target.value)} autoComplete="off" /></label>}
        <button type="submit">{ocupado ? 'Guardando…' : 'Añadir'}</button>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  )
}

function FilaDia({ d, texto, cliente, perfil, admin, alTerminar }: { d: DiaNoLaborable; texto: string; cliente: SupabaseClient; perfil: Perfil; admin: boolean; alTerminar: (t: string) => void }) {
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  async function quitar() {
    if (ocupado) return
    setOcupado(true); setError(null)
    const r = await quitarDias(cliente, perfil.id, clave.current.para(String(d.id)), d.id)
    setOcupado(false)
    if (r.error) { if (esRechazoDefinitivo(r)) clave.current.olvidar(); setError(textoError(r)); return }
    alTerminar(`Quitado: ${texto}, ${tramo(d)}.`)
  }
  return (
    <li>
      <span><strong>{texto}</strong> <span className="suave">{tramo(d)}</span></span>
      {admin && <button type="button" className="secundario" disabled={ocupado} aria-label={`Quitar ${texto}, ${tramo(d)}`} onClick={() => void quitar()}>{ocupado ? 'Quitando…' : 'Quitar'}</button>}
      {error && <span className="error" role="alert">{error}</span>}
    </li>
  )
}
