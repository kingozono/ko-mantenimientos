// Configuración y mediciones de un equipo (#153).
//   · ConfiguracionEquipo (ficha del equipo en Datos maestros): referencia vigente e historial; solo
//     administración registra una referencia nueva.
//   · IntervencionEquipo (taller y recogida, por equipo identificado): referencia a la vista, cambios
//     observados y mediciones antes/después de esa intervención. Necesitan conexión.
// Repositorio público: sin datos.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { fechaHora } from '../lib/ficha'
import {
  MAGNITUDES, guardarConfiguracion, guardarMedicion, leerConfiguraciones, leerMediciones, magnitud, numero,
  referenciaVigente, textoConfiguracion, validarConfiguracion, type Configuracion, type Magnitud, type Medicion,
} from '../lib/configuracion'

function FormConfiguracion({ titulo, boton, alGuardar }: {
  titulo: string; boton: string
  /** `id`: el del envío; se repite en el reintento si no cambian los datos, así no se duplica. */
  alGuardar: (d: Exclude<ReturnType<typeof validarConfiguracion>, { error: string }>, id: string) => Promise<void>
}) {
  const id = useRef<string | null>(null)
  const cambia = (f: (v: string) => void) => (v: string) => { id.current = null; f(v) }
  const [consigna, setConsigna] = useState('')
  const [unidad, setUnidad] = useState('')
  const [modo, setModo] = useState('')
  const [tiempos, setTiempos] = useState('')
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    const d = validarConfiguracion({ consigna, unidad, modo, tiempos })
    if ('error' in d) { setError(d.error); return }
    setOcupado(true)
    setError('')
    id.current ??= crypto.randomUUID()
    try {
      await alGuardar(d, id.current)
      id.current = null
      setConsigna(''); setUnidad(''); setModo(''); setTiempos('')
    } catch (e) {
      setError(`${(e as Error).message}. Puedes volver a intentarlo: no se duplica.`)
    } finally {
      setOcupado(false)
    }
  }
  return (
    <form onSubmit={(ev) => void enviar(ev)} aria-label={titulo} className="form-configuracion">
      <h3>{titulo}</h3>
      <div className="fila-campos">
        <label className="campo">Consigna<input inputMode="decimal" value={consigna} disabled={ocupado} onChange={(e) => cambia(setConsigna)(e.target.value)} /></label>
        <label className="campo">Unidad<input value={unidad} disabled={ocupado} placeholder="ppm, %, g/h…" onChange={(e) => cambia(setUnidad)(e.target.value)} /></label>
      </div>
      <label className="campo">Modo<input value={modo} disabled={ocupado} onChange={(e) => cambia(setModo)(e.target.value)} /></label>
      <label className="campo">Tiempos programados (minutos, separados por comas)
        <input value={tiempos} disabled={ocupado} inputMode="numeric" onChange={(e) => cambia(setTiempos)(e.target.value)} /></label>
      <div className="botones"><button type="submit" disabled={ocupado}>{ocupado ? 'Guardando…' : boton}</button></div>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  )
}

/**
 * Ficha del equipo: referencia vigente, historial y (administración) nueva referencia.
 * Ficha única (23/12/2026): `conHistorial={false}` cuando el historial de configuración ya sale en el historial del equipo
 * (no se repite), y `alGuardar` para que la ficha lo relea tras guardar una referencia.
 */
export function ConfiguracionEquipo({ cliente, equipoId, admin, conHistorial = true, alGuardar, titulo = 'Configuración' }: {
  cliente: SupabaseClient; equipoId: number; admin: boolean; conHistorial?: boolean; alGuardar?: () => void; titulo?: string
}) {
  const [lista, setLista] = useState<Configuracion[] | null>(null)
  const [error, setError] = useState('')
  const [recarga, setRecarga] = useState(0)
  useEffect(() => {
    let vivo = true
    leerConfiguraciones(cliente, equipoId).then((c) => { if (vivo) setLista(c) }).catch((e: Error) => { if (vivo) setError(e.message) })
    return () => { vivo = false }
  }, [cliente, equipoId, recarga])
  const ref = lista ? referenciaVigente(lista) : undefined
  return (
    <div className="bloque configuracion-equipo">
      <h2>{titulo}</h2>
      {error ? <p className="error" role="alert">{error}</p> : lista === null ? <p className="suave">Cargando…</p> : (
        <>
          <p aria-label="Referencia vigente">{ref ? <><strong>Referencia:</strong> {textoConfiguracion(ref)}
            <span className="suave pequeno"> · {fechaHora(ref.creado_en)}</span></> : <span className="suave">Sin configuración de referencia.</span>}</p>
          {conHistorial && lista.length > 0 && (
            <details>
              <summary>Historial ({lista.length})</summary>
              <ul className="historial-configuracion">
                {lista.map((c) => (
                  <li key={c.id}>{fechaHora(c.creado_en)} · {c.trabajo_equipo_id == null ? 'Referencia' : 'Cambio observado en una intervención'}: {textoConfiguracion(c)}</li>
                ))}
              </ul>
            </details>
          )}
          {admin && (
            <FormConfiguracion titulo="Nueva configuración de referencia" boton="Guardar referencia"
              alGuardar={async (d, id) => {
                await guardarConfiguracion(cliente, { id, equipo_id: equipoId, trabajo_equipo_id: null, ...d })
                setRecarga((n) => n + 1)
                alGuardar?.()
              }} />
          )}
        </>
      )}
    </div>
  )
}

const ahoraLocal = () => {
  const d = new Date()
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}

/** Taller y recogida: mediciones y cambios de configuración en esta intervención. */
/**
 * `control` (#349, Taller en PC): la pantalla pone ella el botón «Mediciones y ajustes» en su fila de acciones y aquí
 * solo se despliega el panel, con una ayuda fija sobre la conexión. Sin `control` (Recogida, móvil) queda como estaba.
 */
export type ControlIntervencion = { abierto: boolean; alCambiar: (abierto: boolean) => void; ayudaConexion: string }

export function IntervencionEquipo({ cliente, equipoId, trabajoEquipoId, nombre, control }: {
  cliente: SupabaseClient; equipoId: number; trabajoEquipoId: number; nombre: string; control?: ControlIntervencion
}) {
  const [abiertoPropio, setAbiertoPropio] = useState(false)
  const abierto = control ? control.abierto : abiertoPropio
  const setAbierto = control ? control.alCambiar : setAbiertoPropio
  const [ref, setRef] = useState<Configuracion | null | undefined>(undefined)
  const [mediciones, setMediciones] = useState<Medicion[]>([])
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [recarga, setRecarga] = useState(0)
  const [mag, setMag] = useState<Magnitud>('OZONO_AIRE')
  const [valor, setValor] = useState('')
  const [fase, setFase] = useState<'ANTES' | 'DESPUES'>('ANTES')
  const [punto, setPunto] = useState('')
  const [instrumento, setInstrumento] = useState('')
  const [cuando, setCuando] = useState(ahoraLocal)
  const [ocupado, setOcupado] = useState(false)
  const idMedicion = useRef<string | null>(null)

  useEffect(() => {
    if (!abierto) return
    let vivo = true
    Promise.all([leerConfiguraciones(cliente, equipoId), leerMediciones(cliente, trabajoEquipoId)])
      .then(([c, m]) => { if (vivo) { setRef(referenciaVigente(c) ?? null); setMediciones(m); setError('') } })
      .catch((e: Error) => { if (vivo) setError(`${e.message}. Las mediciones necesitan conexión.`) })
    return () => { vivo = false }
  }, [abierto, cliente, equipoId, trabajoEquipoId, recarga])

  async function medir(ev: FormEvent) {
    ev.preventDefault()
    const v = numero(valor)
    if (v == null || Number.isNaN(v)) { setError('El valor tiene que ser un número de 0 en adelante (por ejemplo 0,05).'); return }
    if (!punto.trim() || !instrumento.trim()) { setError('Indica el punto de medida y el instrumento.'); return }
    if (!cuando) { setError('Indica la fecha y hora de la medición.'); return }
    idMedicion.current ??= crypto.randomUUID()
    setOcupado(true)
    setError('')
    setAviso('')
    try {
      await guardarMedicion(cliente, { id: idMedicion.current, equipo_id: equipoId, trabajo_equipo_id: trabajoEquipoId,
        magnitud: mag, valor: v, fase, punto: punto.trim(), instrumento: instrumento.trim(), medido_en: new Date(cuando).toISOString() })
      idMedicion.current = null
      setValor('')
      setAviso('Medición guardada.')
      setRecarga((n) => n + 1)
    } catch (e) {
      setError(`${(e as Error).message}. Puedes volver a intentarlo: no se duplica.`)
    } finally {
      setOcupado(false)
    }
  }

  if (!abierto) {
    if (control) return null
    return <button type="button" className="secundario" onClick={() => setAbierto(true)} aria-label={`Mediciones y ajustes de ${nombre}`}>Mediciones y ajustes</button>
  }
  const unidad = magnitud(mag)!.unidad
  return (
    <div className="intervencion-equipo" aria-label={`Mediciones y ajustes de ${nombre}`} role="group">
      {control && <p className="ayuda-conexion">{control.ayudaConexion}</p>}
      <p className="pequeno">{ref === undefined ? 'Cargando la referencia…'
        : ref ? <><strong>Referencia:</strong> {textoConfiguracion(ref)}</> : 'Sin configuración de referencia.'}</p>
      {mediciones.length > 0 && (
        <ul className="lista-mediciones" aria-label="Mediciones de esta intervención">
          {mediciones.map((m) => (
            <li key={m.id}>{m.fase === 'ANTES' ? 'Antes' : 'Después'} · {magnitud(m.magnitud)?.texto}: {String(m.valor).replace('.', ',')} {m.unidad}
              <span className="suave pequeno"> · {m.punto} · {m.instrumento} · {fechaHora(m.medido_en)}</span></li>
          ))}
        </ul>
      )}
      <form onSubmit={(ev) => void medir(ev)} aria-label="Nueva medición" className="form-configuracion">
        <h3>Medición</h3>
        <div className="fila-campos">
          <label className="campo">Qué se mide
            <select value={mag} disabled={ocupado} onChange={(e) => { idMedicion.current = null; setMag(e.target.value as Magnitud) }}>
              {MAGNITUDES.map((m) => <option key={m.valor} value={m.valor}>{m.texto} ({m.unidad})</option>)}
            </select>
          </label>
          <label className="campo">Valor ({unidad})
            <input inputMode="decimal" value={valor} disabled={ocupado} onChange={(e) => { idMedicion.current = null; setValor(e.target.value) }} />
          </label>
          <label className="campo">Momento
            <select value={fase} disabled={ocupado} onChange={(e) => { idMedicion.current = null; setFase(e.target.value as 'ANTES' | 'DESPUES') }}>
              <option value="ANTES">Antes</option><option value="DESPUES">Después</option>
            </select>
          </label>
        </div>
        <label className="campo">Punto de medida<input value={punto} disabled={ocupado} onChange={(e) => { idMedicion.current = null; setPunto(e.target.value) }} /></label>
        <label className="campo">Instrumento<input value={instrumento} disabled={ocupado} onChange={(e) => { idMedicion.current = null; setInstrumento(e.target.value) }} /></label>
        <label className="campo">Fecha y hora<input type="datetime-local" value={cuando} disabled={ocupado} onChange={(e) => { idMedicion.current = null; setCuando(e.target.value) }} /></label>
        <div className="botones"><button type="submit" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar medición'}</button></div>
      </form>
      <FormConfiguracion titulo="Cambio de configuración observado" boton="Anotar cambio"
        alGuardar={async (d, id) => {
          await guardarConfiguracion(cliente, { id, equipo_id: equipoId, trabajo_equipo_id: trabajoEquipoId, ...d })
          setAviso('Cambio anotado.')
        }} />
      {aviso && <p role="status">{aviso}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <p className="suave pequeno">{!control && 'Necesitan conexión. '}<button type="button" className="secundario" onClick={() => setAbierto(false)}>Cerrar</button></p>
    </div>
  )
}
