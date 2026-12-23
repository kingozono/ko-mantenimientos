// Mi jornada (#541): fichar entrada, pausas y salida, ver el historial y pedir correcciones. Para toda persona con
// cuenta; ficha solo quien Administración haya dado de alta. Mientras el registro no esté en marcha, «Próximamente».
// Móvil V1.2 · 1D (validado por administración el 23/12/2026): en el móvil del técnico (fuera del PC), la insignia grande de
// estado, los botones Entrar / Pausa / Reanudar / Salir (52 px), «Otro fichaje» como fila y lo de hoy como lista. Solo cambia la
// presentación: la lógica de fichar, la ubicación (un punto solo al fichar), las correcciones y los mensajes son los mismos. En el
// PC y para la oficina, como siempre.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Insignia } from '../componentes/ui/Piezas'
import { AvisoMovil, Pildora, TarjetaMovil, TituloSeccionMovil } from '../componentes/movil/PiezasMovil'
import { usePc } from '../lib/pantalla'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import {
  TEXTO_FICHAJE, diasAtras, fichar, horaMadrid, horas, hoyMadrid, madridAISO, leerAjustes, leerCorrecciones, leerFichajes, leerPersona,
  pedirCorreccion, resumenDia, siguientes, type Ajustes, type Correccion, type Fichaje, type Persona, type TipoFichaje,
} from '../lib/jornada'

const TEXTO_SITUACION = { sin_empezar: 'Todavía no has fichado la entrada', trabajando: 'Trabajando', en_pausa: 'En pausa', terminada: 'Jornada terminada' }
/** Estado de un vistazo (puesta al día del móvil, 22/12): fuera de jornada, trabajando o en pausa, con la hora desde la que vale. */
const ESTADO_CORTO = { sin_empezar: 'Fuera de jornada', trabajando: 'Trabajando', en_pausa: 'En pausa', terminada: 'Fuera de jornada' }
const TONO_ESTADO_JORNADA = { sin_empezar: 'neutra', trabajando: 'ok', en_pausa: 'aviso', terminada: 'neutra' } as const
/** Texto de los botones en el móvil del técnico (maqueta V1.2). En el PC siguen diciendo «Fichar …». */
const BOTON_MOVIL: Record<TipoFichaje, string> = { ENTRADA: 'Entrar', PAUSA: 'Pausa', FIN_PAUSA: 'Reanudar', SALIDA: 'Salir' }
const fechaLarga = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
const fechaCorta = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: '2-digit', month: '2-digit' })

/** La pantalla que se ve mientras el registro de jornada no está en marcha. */
export function Proximamente({ texto, insignia = 'Próximamente' }: { texto?: string; insignia?: string }) {
  return (
    <div className="jornada-proximamente" role="status">
      <svg aria-hidden="true" viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
      </svg>
      <div>
        <p className="titulo">Registro de jornada <Insignia tono="info">{insignia}</Insignia></p>
        <p>{texto ?? 'Aquí podrás fichar la entrada, las pausas y la salida, ver tu historial y pedir correcciones. Administración lo pondrá en marcha cuando esté todo listo.'}</p>
      </div>
    </div>
  )
}

export function MiJornada({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const [base, setBase] = useState<{ ajustes: Ajustes | null; persona: Persona | null } | { error: string } | undefined>(undefined)
  const [fichajes, setFichajes] = useState<Fichaje[]>([])
  const [correcciones, setCorrecciones] = useState<Correccion[]>([])
  const [ahora, setAhora] = useState(() => new Date())
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [verOtros, setVerOtros] = useState(false)
  const [pulsado, setPulsado] = useState<TipoFichaje | null>(null)
  const claves = useRef(new Map<TipoFichaje, ClaveGuardado>())
  const pc = usePc()
  const movil = perfil.rol === 'tecnico' && !pc

  const leerTodo = useCallback(async () => {
    try {
      const ajustes = await leerAjustes(cliente)
      if (!ajustes?.activo) { setBase({ ajustes, persona: null }); return }
      const [persona, f, c] = await Promise.all([
        leerPersona(cliente, perfil.id), leerFichajes(cliente, diasAtras(31), hoyMadrid(), perfil.id),
        leerCorrecciones(cliente, { usuarioId: perfil.id }),
      ])
      setBase({ ajustes, persona }); setFichajes(f); setCorrecciones(c)
    } catch (e) { setBase({ error: (e as Error).message }) }
  }, [cliente, perfil.id])
  useEffect(() => { void leerTodo() }, [leerTodo])
  useEffect(() => { const t = setInterval(() => setAhora(new Date()), 30000); return () => clearInterval(t) }, [])

  const hoy = hoyMadrid()
  const deHoy = useMemo(() => fichajes.filter((f) => f.fecha === hoy), [fichajes, hoy])
  const dia = resumenDia(deHoy, ahora)
  const historial = useMemo(() => {
    const m = new Map<string, Fichaje[]>()
    for (const f of fichajes) if (f.fecha !== hoy) m.set(f.fecha, [...(m.get(f.fecha) ?? []), f])
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]))
  }, [fichajes, hoy])

  const pantalla = (cuerpo: React.ReactNode) => (
    <section className="mi-jornada">
      <TituloSeccion etiqueta={fechaLarga(hoy)} titulo="Mi jornada" />
      {cuerpo}
    </section>
  )

  if (base === undefined) return pantalla(<p className="suave">Cargando…</p>)
  if ('error' in base) return pantalla(<p className="error" role="alert">No se ha podido leer tu jornada: {base.error}</p>)
  if (!base.ajustes?.activo) return pantalla(<Proximamente />)
  // El registro ya está en marcha: no es «Próximamente» para quien no ficha (puesta al día del 22/12). Sin fila, aún no está
  // dada de alta; con la fila y «no ficha», lo ha decidido administración.
  if (!base.persona) return pantalla(<Proximamente insignia="Sin dar de alta" texto="El registro de jornada ya está en marcha, pero tu cuenta todavía no está dada de alta. Habla con administración." />)
  if (!base.persona.ficha) return pantalla(<Proximamente insignia="No fichas" texto="El registro de jornada está en marcha, pero administración ha indicado que tu cuenta no ficha. Si crees que es un error, habla con administración." />)
  const ajustes = base.ajustes

  async function pulsar(tipo: TipoFichaje) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setError('Sin conexión no se puede fichar: la hora la pone el servidor. Inténtalo en cuanto tengas cobertura.'); return
    }
    setOcupado(true); setPulsado(tipo); setError(null); setAviso(null)
    const punto = ajustes.guardar_ubicacion ? await unPunto() : null
    const k = claves.current.get(tipo) ?? new ClaveGuardado()
    claves.current.set(tipo, k)
    const r = await fichar(cliente, perfil.id, k.para(tipo), tipo, punto)
    setOcupado(false); setPulsado(null)
    if (!r.error) { k.olvidar(); setVerOtros(false); setAviso('Fichaje registrado') /* decisión del 20/12, 22:35: tras pinchar, solo esto */; void leerTodo(); return }
    if (esRechazoDefinitivo(r)) k.olvidar()
    setError(textoError(r))
  }

  const botones = siguientes(dia.situacion)
  // Hora del último fichaje que cambia el estado (entrada, pausa o fin de pausa): «Trabajando desde las 07:58».
  const ultimo = deHoy.length > 0 ? deHoy[deHoy.length - 1] : null
  const desde = ultimo && (dia.situacion === 'trabajando' || dia.situacion === 'en_pausa') ? horaMadrid(ultimo.hora) : null
  const reloj = ahora.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' })
  const situacionTexto = dia.situacion === 'trabajando' || dia.situacion === 'en_pausa' ? `${horas(dia.minutos)} trabajadas hoy`
    : `${TEXTO_SITUACION[dia.situacion]}${dia.minutos > 0 ? ` · ${horas(dia.minutos)} hoy` : ''}`
  const notaFichaje = `Se guarda la hora del servidor${ajustes.guardar_ubicacion ? ' y un único punto de ubicación, solo en el momento de fichar' : ''}. Un fichaje no se borra: si te equivocas, pide una corrección.`
  const otros = (['ENTRADA', 'PAUSA', 'FIN_PAUSA', 'SALIDA'] as TipoFichaje[]).filter((t) => !botones.includes(t))

  if (movil) {
    // Principal (azul): Entrar, Reanudar y, trabajando, Salir. Secundario (blanco): Pausa y, en pausa, Salir. Como en la maqueta.
    const secundario = (t: TipoFichaje) => t === 'PAUSA' || (t === 'SALIDA' && dia.situacion === 'en_pausa')
    return pantalla(
      <div className="mj-v12">
        <TarjetaMovil className={`mj-estado ${dia.situacion}`} etiqueta="Tu jornada">
          <p className="mj-eyebrow">Ahora · <span aria-label="Hora actual">{reloj}</span></p>
          <p className="estado-jornada mj-insignia">
            <span className={`mv-pildora mv-pildora-${TONO_ESTADO_JORNADA[dia.situacion]} mv-pildora-grande`}>
              {ESTADO_CORTO[dia.situacion]}{desde ? ` desde las ${desde}` : ''}
            </span>
          </p>
          <p className="mj-situacion">{situacionTexto}</p>
          <div className={`mj-botones${botones.length > 1 ? ' dos' : ''}`}>
            {botones.map((t) => (
              <button key={t} type="button" className={`mv-boton${secundario(t) ? ' secundario' : ''}`} disabled={ocupado} onClick={() => void pulsar(t)}>
                {pulsado === t ? 'Fichando…' : BOTON_MOVIL[t]}
              </button>
            ))}
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          {aviso && <p className="ok" role="status">{aviso}</p>}
        </TarjetaMovil>
        <AvisoMovil tono="info">{notaFichaje}</AvisoMovil>
        <div className="mv-tarjeta mv-filas">
          <button type="button" className="mv-fila" aria-expanded={verOtros} aria-controls="mj-otros" onClick={() => setVerOtros((v) => !v)}>
            <span className="mv-icono-caja" aria-hidden="true">{ICONO_LAPIZ}</span>
            <span className="mv-fila-texto"><strong>Otro fichaje</strong><small>Si no es el que toca: {otros.map((t) => TEXTO_FICHAJE[t].toLowerCase()).join(', ')}</small></span>
            <svg className={`mv-fila-flecha mj-flecha${verOtros ? ' abierta' : ''}`} viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor"
              strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M9 6l6 6-6 6" /></svg>
          </button>
          {verOtros && (
            <div id="mj-otros" className="mj-otros" aria-label="Otros fichajes" role="group">
              {otros.map((t) => (
                <button key={t} type="button" className="mv-boton secundario" disabled={ocupado} onClick={() => void pulsar(t)}>{pulsado === t ? 'Fichando…' : TEXTO_FICHAJE[t]}</button>
              ))}
            </div>
          )}
        </div>

        <section aria-label="Hoy">
          <TituloSeccionMovil>Hoy</TituloSeccionMovil>
          <TarjetaMovil ajustada>
            {deHoy.length === 0 ? <p className="suave mj-vacio">Todavía no has fichado hoy.</p> : (
              <ul className="lista-limpia mj-lista">
                {deHoy.map((f) => (
                  <li key={f.id}><span className="mj-hora">{horaMadrid(f.hora)}</span><span className="mj-tipo">{TEXTO_FICHAJE[f.tipo]}</span>{f.corregido && <Pildora>Corregido</Pildora>}</li>
                ))}
              </ul>
            )}
          </TarjetaMovil>
        </section>

        <section aria-label="Últimos 30 días">
          <TituloSeccionMovil>Mi historial</TituloSeccionMovil>
          <TarjetaMovil ajustada>
            {historial.length === 0 ? <p className="suave mj-vacio">Sin días anteriores.</p> : (
              <ul className="lista-limpia mj-lista mj-historial">
                {historial.map(([d, fs]) => {
                  const r = resumenDia(fs)
                  return (
                    <li key={d}>
                      <div className="mj-dia"><strong>{fechaCorta(d)}</strong><span>{horas(r.minutos)}{r.incompleto && <> <Pildora tono="aviso">Revisar</Pildora></>}</span></div>
                      <small className="suave">{fs.map((f) => `${TEXTO_FICHAJE[f.tipo]} ${horaMadrid(f.hora)}${f.corregido ? ' (corregido)' : ''}`).join(' · ')}</small>
                    </li>
                  )
                })}
              </ul>
            )}
          </TarjetaMovil>
        </section>

        <PedirCorreccion cliente={cliente} perfil={perfil} fichajes={fichajes} correcciones={correcciones} alPedir={() => void leerTodo()} movil />
      </div>,
    )
  }

  return pantalla(
    <>
      <div className={`tarjeta-jornada ${dia.situacion}`}>
        <p className="etiqueta-jornada">Tu jornada</p>
        <p className={`estado-jornada ${dia.situacion}`}>
          <Insignia tono={TONO_ESTADO_JORNADA[dia.situacion]}>{ESTADO_CORTO[dia.situacion]}{desde ? ` desde las ${desde}` : ''}</Insignia>
        </p>
        <p className="reloj-jornada" aria-label="Hora actual">{reloj}</p>
        <p className="situacion-jornada">{situacionTexto}</p>
        <div className="botones-jornada">
          {botones.map((t, i) => (
            <button key={t} type="button" className={`boton${i > 0 ? ' secundario' : ''}`} disabled={ocupado} onClick={() => void pulsar(t)}>
              {pulsado === t ? 'Fichando…' : `Fichar ${TEXTO_FICHAJE[t].toLowerCase()}`}
            </button>
          ))}
        </div>
        {!verOtros ? (
          <button type="button" className="enlace otro-fichaje" onClick={() => setVerOtros(true)}>Otro fichaje</button>
        ) : (
          <div className="otros-fichajes" aria-label="Otros fichajes">
            {otros.map((t) => (
              <button key={t} type="button" className="boton secundario" disabled={ocupado} onClick={() => void pulsar(t)}>{pulsado === t ? 'Fichando…' : TEXTO_FICHAJE[t]}</button>
            ))}
          </div>
        )}
        <p className="nota-jornada suave pequeno">{notaFichaje}</p>
        {error && <p className="error" role="alert">{error}</p>}
        {aviso && <p className="ok" role="status">{aviso}</p>}
      </div>

      <section className="bloque-jornada" aria-label="Hoy">
        <h2>Hoy</h2>
        {deHoy.length === 0 ? <p className="suave">Sin fichajes todavía.</p> : (
          <ul className="lista-fichajes">
            {deHoy.map((f) => (
              <li key={f.id}><span className="hora">{horaMadrid(f.hora)}</span> {TEXTO_FICHAJE[f.tipo]}{f.corregido && <Insignia tono="neutra">Corregido</Insignia>}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="bloque-jornada" aria-label="Últimos 30 días">
        <h2>Mi historial</h2>
        {historial.length === 0 ? <p className="suave">Sin días anteriores.</p> : (
          <ul className="lista-historial">
            {historial.map(([d, fs]) => {
              const r = resumenDia(fs)
              return (
                <li key={d}>
                  <div className="dia-historial"><strong>{fechaCorta(d)}</strong><span className="total">{horas(r.minutos)}{r.incompleto && <> <Insignia tono="aviso">Revisar</Insignia></>}</span></div>
                  <p className="suave pequeno">{fs.map((f) => `${TEXTO_FICHAJE[f.tipo]} ${horaMadrid(f.hora)}${f.corregido ? ' (corregido)' : ''}`).join(' · ')}</p>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <PedirCorreccion cliente={cliente} perfil={perfil} fichajes={fichajes} correcciones={correcciones} alPedir={() => void leerTodo()} />
    </>,
  )
}

/** Un punto de ubicación, solo en el momento de fichar. Si no hay permiso o tarda, se ficha igual sin él. */
function unPunto(): Promise<{ latitud: number; longitud: number; precision: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(null)
  return new Promise((res) => {
    navigator.geolocation.getCurrentPosition(
      (p) => res({ latitud: p.coords.latitude, longitud: p.coords.longitude, precision: p.coords.accuracy }),
      () => res(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 })
  })
}

const TEXTO_ACCION = { NUEVO: 'Me falta un fichaje', CAMBIAR: 'Cambiar la hora de un fichaje', ANULAR: 'Anular un fichaje erróneo' }
const TEXTO_ESTADO = { PENDIENTE: 'Pendiente', APROBADA: 'Aprobada', RECHAZADA: 'Rechazada' } as const
const TONO_ESTADO = { PENDIENTE: 'aviso', APROBADA: 'ok', RECHAZADA: 'error' } as const

function PedirCorreccion({ cliente, perfil, fichajes, correcciones, alPedir, movil = false }: {
  cliente: SupabaseClient; perfil: Perfil; fichajes: Fichaje[]; correcciones: Correccion[]; alPedir: () => void; movil?: boolean
}) {
  // Móvil V1.2 · 1D: mismo formulario y misma lógica; solo cambian la caja y los botones (52 px).
  const boton = movil ? 'mv-boton' : 'boton'
  const caja = (c: React.ReactNode) => (movil ? <div className="mv-tarjeta">{c}</div> : c)
  const [abierto, setAbierto] = useState(false)
  const [accion, setAccion] = useState<Correccion['accion']>('NUEVO')
  const [fichajeId, setFichajeId] = useState('')
  const [tipo, setTipo] = useState<TipoFichaje>('ENTRADA')
  const [fecha, setFecha] = useState(hoyMadrid())
  const [hora, setHora] = useState('')
  const [motivo, setMotivo] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  const pendientes = new Set(correcciones.filter((c) => c.estado === 'PENDIENTE').map((c) => c.fichaje_id))
  const elegibles = [...fichajes].reverse().filter((f) => !pendientes.has(f.id))
  const elegido = fichajes.find((f) => String(f.id) === fichajeId)
  const necesitaHora = accion !== 'ANULAR'
  const listo = motivo.trim() !== '' && (accion === 'NUEVO' || !!elegido) && (!necesitaHora || (!!fecha && !!hora))

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    if (!listo) return
    // La hora que escribe la persona es hora de Madrid, esté donde esté configurado el dispositivo.
    const iso = necesitaHora ? madridAISO(accion === 'CAMBIAR' && elegido ? elegido.fecha : fecha, hora) : null
    if (necesitaHora && !iso) { setError('Esa hora no existe ese día por el cambio de hora: escribe otra.'); return }
    const datos = { accion, fichajeId: accion === 'NUEVO' ? null : Number(fichajeId), tipo: accion === 'NUEVO' ? tipo : null, hora: iso, motivo: motivo.trim() }
    setOcupado(true); setError(null)
    const r = await pedirCorreccion(cliente, perfil.id, clave.current.para(JSON.stringify(datos)), datos)
    setOcupado(false)
    if (!r.error) { clave.current.olvidar(); setAbierto(false); setMotivo(''); setHora(''); setFichajeId(''); alPedir(); return }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  return (
    <section className={movil ? 'mj-correcciones' : 'bloque-jornada'} aria-label="Correcciones">
      {movil ? <TituloSeccionMovil>Correcciones</TituloSeccionMovil> : <h2>Correcciones</h2>}
      {caja(<>
      {correcciones.length > 0 && (
        <ul className="lista-correcciones">
          {correcciones.slice(0, 10).map((c) => (
            <li key={c.id}>
              <Insignia tono={TONO_ESTADO[c.estado]}>{TEXTO_ESTADO[c.estado]}</Insignia>{' '}
              {TEXTO_ACCION[c.accion]}{c.hora_propuesta ? ` · ${fechaCorta(c.hora_propuesta.slice(0, 10))} ${horaMadrid(c.hora_propuesta)}` : ''}
              <span className="suave pequeno"> — {c.motivo}{c.respuesta ? ` · Respuesta: ${c.respuesta}` : ''}</span>
            </li>
          ))}
        </ul>
      )}
      {!abierto ? (
        <button type="button" className={`${boton} secundario`} onClick={() => setAbierto(true)}>Pedir corrección</button>
      ) : (
        <form className="form-correccion" onSubmit={(e) => void enviar(e)} aria-label="Pedir corrección">
          <fieldset disabled={ocupado}>
            <label className="campo">Qué pasa
              <select value={accion} onChange={(e) => setAccion(e.target.value as Correccion['accion'])}>
                {(Object.keys(TEXTO_ACCION) as Correccion['accion'][]).map((a) => <option key={a} value={a}>{TEXTO_ACCION[a]}</option>)}
              </select>
            </label>
            {accion === 'NUEVO' ? (
              <>
                <label className="campo">Fichaje que falta
                  <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoFichaje)}>
                    {(Object.keys(TEXTO_FICHAJE) as TipoFichaje[]).map((t) => <option key={t} value={t}>{TEXTO_FICHAJE[t]}</option>)}
                  </select>
                </label>
                <label className="campo">Día<input type="date" value={fecha} max={hoyMadrid()} onChange={(e) => setFecha(e.target.value)} /></label>
              </>
            ) : (
              <label className="campo">Fichaje
                <select value={fichajeId} onChange={(e) => setFichajeId(e.target.value)}>
                  <option value="">Elige el fichaje</option>
                  {elegibles.map((f) => <option key={f.id} value={f.id}>{fechaCorta(f.fecha)} · {TEXTO_FICHAJE[f.tipo]} {horaMadrid(f.hora)}</option>)}
                </select>
              </label>
            )}
            {necesitaHora && <label className="campo">Hora buena<input type="time" value={hora} onChange={(e) => setHora(e.target.value)} /></label>}
            <label className="campo">Motivo<textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Qué pasó" /></label>
          </fieldset>
          <p className="suave pequeno">La revisa administración. Tu fichaje original se conserva siempre.</p>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="acciones">
            <button type="submit" className={boton} disabled={!listo || ocupado}>{ocupado ? 'Enviando…' : 'Enviar corrección'}</button>
            <button type="button" className={`${boton} secundario`} disabled={ocupado} onClick={() => setAbierto(false)}>Cancelar</button>
          </div>
        </form>
      )}
      </>)}
    </section>
  )
}

/** Lápiz («Otro fichaje»). */
const ICONO_LAPIZ = (
  <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true" focusable="false"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
)
