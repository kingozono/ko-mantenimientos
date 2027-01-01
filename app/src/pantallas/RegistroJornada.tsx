// Configurar → Registro de jornada (#541). Administración: puesta en marcha, ubicación, quién ficha y dónde empieza su
// jornada, correcciones pendientes e informe del mes. La oficina la ve sin poder cambiar nada.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { CabeceraPantalla } from '../componentes/ui/CabeceraPantalla'
import { claseConfirmaPeligro } from '../componentes/ui/BotonPeligro'
import { Insignia } from '../componentes/ui/Piezas'
import { usePantallaEstrecha } from '../lib/movilAdmin'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { nombrePapel, type UsuarioLista } from './Usuarios'
import { Proximamente } from './MiJornada'
import {
  TEXTO_FICHAJE, TEXTO_INICIO, decidirCorreccion, guardarAjustes, guardarPersona, horaMadrid, horas, leerAjustes,
  leerCorrecciones, leerFichajes, leerFichajesPorId, leerPersonas, resumenDia, type Ajustes, type Correccion, type Fichaje, type FichajeOriginal, type Persona,
} from '../lib/jornada'

const ACCION = { NUEVO: 'Añadir', CAMBIAR: 'Cambiar hora', ANULAR: 'Anular' } as const
const primerDiaMes = (m: string) => `${m}-01`
const ultimoDiaMes = (m: string) => { const [a, mm] = m.split('-').map(Number); return new Date(Date.UTC(a, mm, 0)).toISOString().slice(0, 10) }

export function RegistroJornada({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const admin = perfil.rol === 'administracion'
  const [ajustes, setAjustes] = useState<Ajustes | null | undefined | { error: string }>(undefined)
  const [usuarios, setUsuarios] = useState<UsuarioLista[]>([])
  const rotulo = useRotulo()
  const [personas, setPersonas] = useState<Persona[]>([])
  const [pendientes, setPendientes] = useState<Correccion[]>([])
  const [originales, setOriginales] = useState<Map<number, FichajeOriginal> | { error: string }>(new Map())
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [confirmo, setConfirmo] = useState(false)
  const [version, setVersion] = useState(0)   // cada cambio guardado vuelve a leer el informe del mes (P1 del dictamen)
  const claves = useRef(new Map<string, ClaveGuardado>())
  const clave = (k: string, cuerpo: unknown) => { const c = claves.current.get(k) ?? new ClaveGuardado(); claves.current.set(k, c); return { c, uuid: c.para(JSON.stringify(cuerpo)) } }

  const leer = useCallback(async () => {
    try {
      const a = await leerAjustes(cliente)
      setAjustes(a)
      if (!a || !admin) return
      const [u, p, c] = await Promise.all([
        cliente.from('usuarios').select('id, nombre, rol, activo').order('nombre').then(({ data, error: e }) => { if (e) throw new Error(e.message); return (data ?? []) as UsuarioLista[] }),
        leerPersonas(cliente), leerCorrecciones(cliente, { pendientes: true }),
      ])
      setUsuarios(u); setPersonas(p); setPendientes(c)
      // El fichaje original de cada petición de cambiar o anular, para saber qué se aprueba (P1-2 del dictamen).
      try { setOriginales(await leerFichajesPorId(cliente, [...new Set(c.map((x) => x.fichaje_id).filter((x): x is number => x != null))])) }
      catch (e) { setOriginales({ error: (e as Error).message }) }
    } catch (e) { setAjustes({ error: (e as Error).message }) }
  }, [cliente, admin])
  useEffect(() => { void leer() }, [leer])

  async function ejecutar(k: string, cuerpo: unknown, hacer: (uuid: string) => Promise<{ error: unknown }>) {
    const { c, uuid } = clave(k, cuerpo)
    setOcupado(true); setError(null)
    const r = await hacer(uuid)
    setOcupado(false)
    if (!r.error) { c.olvidar(); setVersion((v) => v + 1); void leer(); return true }
    if (esRechazoDefinitivo(r as never)) c.olvidar()
    setError(textoError(r as never))
    return false
  }

  const cabecera = <CabeceraPantalla etiqueta="Configurar" titulo="Registro de jornada" sub="Fichaje de entrada, pausas y salida. La hora la pone el servidor y ningún fichaje se borra." />
  if (ajustes === undefined) return <section className="registro-jornada">{cabecera}<p className="suave">Cargando…</p></section>
  if (ajustes === null) return <section className="registro-jornada">{cabecera}<Proximamente texto="La base del registro de jornada todavía no está instalada. Cuando se aplique, desde aquí se pondrá en marcha." /></section>
  if ('error' in ajustes) return <section className="registro-jornada">{cabecera}<p className="error" role="alert">No se ha podido leer: {ajustes.error}</p></section>
  if (!admin) return <section className="registro-jornada">{cabecera}<p className="suave">Solo administración configura el registro de jornada.</p>{!ajustes.activo && <Proximamente />}</section>

  const deUsuario = (id: string) => personas.find((p) => p.usuario_id === id)
  const activos = usuarios.filter((u) => u.activo)

  return (
    <section className="registro-jornada">
      {cabecera}
      {error && <p className="error" role="alert">{error}</p>}

      <div className="bloque-jornada estado-registro">
        <h2>Estado {ajustes.activo ? <Insignia tono="ok">En marcha</Insignia> : <Insignia tono="neutra">Apagado</Insignia>}</h2>
        {ajustes.activo ? (
          <>
            <p>Las personas dadas de alta abajo pueden fichar desde «Mi jornada».</p>
            <button type="button" className="boton secundario" disabled={ocupado}
              onClick={() => void ejecutar('apagar', [false, ajustes.guardar_ubicacion], (u) => guardarAjustes(cliente, perfil.id, u, { ...ajustes, activo: false }))}>
              Apagar el registro
            </button>
          </>
        ) : (
          <>
            <p>Mientras esté apagado nadie puede fichar y las pantallas dicen «Próximamente».</p>
            <label className="filtro-casilla">
              <input type="checkbox" checked={confirmo} onChange={(e) => setConfirmo(e.target.checked)} />
              La asesoría laboral lo ha revisado y ha dado su conformidad.
            </label>
            <button type="button" className="boton" disabled={ocupado || !confirmo}
              onClick={() => void ejecutar('encender', [true, ajustes.guardar_ubicacion], (u) => guardarAjustes(cliente, perfil.id, u, { ...ajustes, activo: true }))}>
              Poner en marcha
            </button>
          </>
        )}
        <label className="filtro-casilla">
          <input type="checkbox" checked={ajustes.guardar_ubicacion} disabled={ocupado}
            onChange={(e) => void ejecutar(`ubicacion-${e.target.checked}`, [ajustes.activo, e.target.checked],
              (u) => guardarAjustes(cliente, perfil.id, u, { ...ajustes, guardar_ubicacion: e.target.checked }))} />
          Guardar un punto de ubicación al fichar (solo en ese momento, nunca seguimiento).
        </label>
      </div>

      <div className="bloque-jornada">
        <h2>Quién ficha</h2>
        {activos.length === 0 ? <p className="suave">No hay cuentas activas.</p> : (
          <table className="lista tabla-jornada">
            <thead><tr><th>Persona</th><th>Papel</th><th>Ficha</th><th>Dónde empieza su jornada</th></tr></thead>
            <tbody>
              {activos.map((u) => {
                const p = deUsuario(u.id) ?? { usuario_id: u.id, ficha: false, inicio_jornada: 'SIN_DEFINIR' as const }
                const guardar = (n: Persona) => void ejecutar(`persona-${u.id}`, n, (k) => guardarPersona(cliente, perfil.id, k, n))
                return (
                  <tr key={u.id}>
                    <td data-etiqueta={rotulo('Persona')}>{u.nombre}</td><td data-etiqueta={rotulo('Papel')}>{nombrePapel(u.rol)}</td>
                    <td data-etiqueta={rotulo('Ficha')}><input type="checkbox" aria-label={`${u.nombre} ficha`} checked={p.ficha} disabled={ocupado} onChange={(e) => guardar({ ...p, ficha: e.target.checked })} /></td>
                    <td data-etiqueta={rotulo('Dónde empieza')}>
                      <select aria-label={`Dónde empieza la jornada de ${u.nombre}`} value={p.inicio_jornada} disabled={ocupado}
                        onChange={(e) => guardar({ ...p, inicio_jornada: e.target.value as Persona['inicio_jornada'] })}>
                        {(Object.keys(TEXTO_INICIO) as Persona['inicio_jornada'][]).map((k) => <option key={k} value={k}>{TEXTO_INICIO[k]}</option>)}
                      </select>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      <div className="bloque-jornada">
        <h2>Correcciones pendientes {pendientes.length > 0 && <Insignia tono="aviso">{pendientes.length}</Insignia>}</h2>
        {pendientes.length === 0 ? <p className="suave">No hay ninguna.</p> : (
          <ul className="lista-correcciones">
            {pendientes.map((c) => (
              <CorreccionPendiente key={c.id} c={c} original={c.fichaje_id == null ? null : originales instanceof Map ? originales.get(c.fichaje_id) ?? 'falta' : 'falta'} nombre={usuarios.find((u) => u.id === c.usuario_id)?.nombre ?? 'Persona'} ocupado={ocupado}
                decidir={(aprobar, respuesta) => ejecutar(`decidir-${c.id}`, [aprobar, respuesta], (k) => decidirCorreccion(cliente, perfil.id, k, c.id, aprobar, respuesta))} />
            ))}
          </ul>
        )}
      </div>

      <InformeMes cliente={cliente} usuarios={usuarios} version={version} />
    </section>
  )
}

/** En el móvil de administración las tablas salen en tarjetas, sin cabecera: cada dato lleva su nombre delante. */
function useRotulo() {
  // Las dos tablas solo las ve administración: aquí basta con saber si la pantalla es estrecha.
  const estrecha = usePantallaEstrecha()
  return (texto: string) => (estrecha ? texto : undefined)
}

const diaHora = (iso: string) =>
  `${new Date(iso).toLocaleDateString('es-ES', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'Europe/Madrid' })} ${horaMadrid(iso)}`

function CorreccionPendiente({ c, original, nombre, ocupado, decidir }: {
  c: Correccion; original: FichajeOriginal | 'falta' | null; nombre: string; ocupado: boolean
  decidir: (aprobar: boolean, respuesta: string | null) => Promise<boolean>
}) {
  const [rechazando, setRechazando] = useState(false)
  const [respuesta, setRespuesta] = useState('')
  // Cambiar o anular sin poder ver el fichaje original no se presenta como algo seguro de aprobar: solo se puede rechazar.
  const sinOriginal = c.accion !== 'NUEVO' && (original === 'falta' || original === null)
  const orig = original && original !== 'falta' ? original : null
  return (
    <li aria-label={`Corrección de ${nombre}`}>
      <p><strong>{nombre}</strong> · {ACCION[c.accion]}</p>
      {c.accion !== 'NUEVO' && (orig
        ? <p className="pequeno">Fichaje original: <strong>{TEXTO_FICHAJE[orig.tipo]}</strong> del {diaHora(orig.hora)}</p>
        : <p className="error pequeno" role="alert">No se encuentra el fichaje original: no se puede aprobar con seguridad. Recárgalo o recházala.</p>)}
      {c.accion === 'CAMBIAR' && c.hora_propuesta && <p className="pequeno">Hora pedida: <strong>{diaHora(c.hora_propuesta)}</strong>
        {c.tipo && orig && c.tipo !== orig.tipo ? ` · como ${TEXTO_FICHAJE[c.tipo].toLowerCase()}` : ''}</p>}
      {c.accion === 'ANULAR' && orig && <p className="pequeno">Se pide anularlo: dejaría de contar en la jornada (queda guardado).</p>}
      {c.accion === 'NUEVO' && c.tipo && c.hora_propuesta && <p className="pequeno">Añadir <strong>{TEXTO_FICHAJE[c.tipo].toLowerCase()}</strong> el {diaHora(c.hora_propuesta)}</p>}
      <p className="suave pequeno">Motivo: {c.motivo}</p>
      {!rechazando ? (
        <div className="acciones">
          {/* 23/12: aprobar una petición de anular ES anular el fichaje: en rojo. */}
          <button type="button" className={`boton pequeno${c.accion === 'ANULAR' ? ` ${claseConfirmaPeligro}` : ''}`} disabled={ocupado || sinOriginal} onClick={() => void decidir(true, null)}>Aprobar</button>
          <button type="button" className="boton secundario pequeno" disabled={ocupado} onClick={() => setRechazando(true)}>Rechazar</button>
        </div>
      ) : (
        <div className="acciones">
          <input aria-label="Motivo del rechazo" placeholder="Por qué se rechaza" value={respuesta} onChange={(e) => setRespuesta(e.target.value)} />
          <button type="button" className="boton secundario pequeno" disabled={ocupado || !respuesta.trim()} onClick={() => void decidir(false, respuesta.trim())}>Rechazar</button>
          <button type="button" className="enlace pequeno" onClick={() => setRechazando(false)}>Cancelar</button>
        </div>
      )}
    </li>
  )
}

function InformeMes({ cliente, usuarios, version }: { cliente: SupabaseClient; usuarios: UsuarioLista[]; version: number }) {
  const rotulo = useRotulo()
  const [mes, setMes] = useState(() => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 7))
  const [fichajes, setFichajes] = useState<Fichaje[] | { error: string } | null>(null)
  useEffect(() => {
    let vivo = true
    leerFichajes(cliente, primerDiaMes(mes), ultimoDiaMes(mes)).then((f) => { if (vivo) setFichajes(f) })
      .catch((e: Error) => { if (vivo) setFichajes({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, mes, version])

  const filas = useMemo(() => {
    if (!Array.isArray(fichajes)) return []
    const por = new Map<string, Map<string, Fichaje[]>>()
    for (const f of fichajes) {
      const d = por.get(f.usuario_id) ?? new Map<string, Fichaje[]>()
      d.set(f.fecha, [...(d.get(f.fecha) ?? []), f]); por.set(f.usuario_id, d)
    }
    return [...por.entries()].map(([id, dias]) => {
      const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })
      const res = [...dias.entries()].map(([d, fs]) => resumenDia(fs, d === hoy ? new Date() : null))
      return { id, nombre: usuarios.find((u) => u.id === id)?.nombre ?? 'Persona', dias: dias.size,
        minutos: res.reduce((s, r) => s + r.minutos, 0), revisar: res.filter((r) => r.incompleto).length }
    }).sort((a, b) => a.nombre.localeCompare(b.nombre))
  }, [fichajes, usuarios])

  return (
    <div className="bloque-jornada">
      <h2>Informe del mes</h2>
      <div className="datos-barra">
        <label className="campo">Mes<input type="month" value={mes} onChange={(e) => { if (e.target.value) { setFichajes(null); setMes(e.target.value) } }} /></label>
        <button type="button" className="boton secundario" disabled title="Próximamente">Exportar PDF · próximamente</button>
        <button type="button" className="boton secundario" disabled title="Próximamente">Exportar Excel · próximamente</button>
      </div>
      {fichajes === null ? <p className="suave">Cargando…</p>
        : 'error' in fichajes ? <p className="error" role="alert">{fichajes.error}</p>
        : filas.length === 0 ? <p className="suave">Sin fichajes este mes.</p> : (
          <table className="lista tabla-jornada">
            <thead><tr><th>Persona</th><th className="num">Días</th><th className="num">Horas</th><th>Revisar</th></tr></thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.id}>
                  <td data-etiqueta={rotulo('Persona')}>{f.nombre}</td><td className="num" data-etiqueta={rotulo('Días')}>{f.dias}</td><td className="num" data-etiqueta={rotulo('Horas')}>{horas(f.minutos)}</td>
                  <td data-etiqueta={rotulo('Revisar')}>{f.revisar > 0 ? <Insignia tono="aviso">{f.revisar} {f.revisar === 1 ? 'día' : 'días'}</Insignia> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
    </div>
  )
}
