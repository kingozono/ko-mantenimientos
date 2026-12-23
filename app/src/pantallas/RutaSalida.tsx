// Ruta de una salida con Google (#47). Solo oficina y administración.
// Con Google: orden calculado, tiempo y km. Sin Google: aviso con el motivo, el orden de la salida
// (sin optimizar) y «Abrir en Google Maps». Más de 25 paradas: no se pide y se explica por qué.
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { fechaCorta } from '../lib/vencimientos'
import {
  MAX_PARADAS, cargarSalidaRuta, paradasDeRuta, pedirRuta, problemas,
  textoDistancia, textoDuracion, type ParadaRutaSalida, type Resultado, type SalidaRuta, type Tramo,
} from '../lib/rutaSalida'
import { motivoDireccionNoValida } from '../lib/rutaGoogle'
import { VisitasPorAvisar } from '../componentes/avisar/VisitasPorAvisar'
import { DIRECCION_TALLER } from '../lib/direccionTaller'

const ACCION: Record<string, string> = {
  RECOGIDA: 'Recogida', ENTREGA: 'Entrega', MANTENIMIENTO_CENTRO: 'Mantenimiento en el centro', REPARACION: 'Reparación', PRESUPUESTO: 'Presupuesto',
}

function ListaParadas({ paradas, etiqueta }: { paradas: ParadaRutaSalida[]; etiqueta: string }) {
  return (
    <ol className="ruta-orden" aria-label={etiqueta}>
      {paradas.map((p) => (
        <li key={p.id}>
          <div><strong>{p.etiqueta || p.plan_id}</strong> <span className="mono suave pequeno">{p.plan_id}</span></div>
          <div className="suave pequeno">
            {ACCION[p.accion] ?? p.accion}{p.cita_hora ? ` · cita ${p.cita_hora}` : ''} · {p.direccion || 'sin dirección'}
          </div>
        </li>
      ))}
    </ol>
  )
}

/** Un botón por tramo de Google Maps (en el móvil, Maps admite como mucho 3 paradas intermedias). */
function TramosMaps({ tramos }: { tramos: Tramo[] }) {
  if (tramos.length === 0) return null
  return (
    <div className="ruta-tramos">
      <p className="suave pequeno">
        Abrir en Google Maps{tramos.length > 1 ? `, por tramos (en el móvil, Maps admite como mucho 3 paradas seguidas): abre el siguiente al acabar el anterior` : ''}.
      </p>
      <div className="botones">
        {tramos.map((t, i) => (
          <a key={i} className="boton secundario" href={t.enlace} target="_blank" rel="noopener noreferrer"
             title={t.desde ? `De ${t.desde} a ${t.hasta}` : undefined}>
            {tramos.length === 1 ? 'Abrir en Google Maps' : `Tramo ${i + 1}`}
            {tramos.length > 1 && t.desde && <>{' '}<span className="suave pequeno">({t.desde} → {t.hasta})</span></>}
          </a>
        ))}
      </div>
    </div>
  )
}

export function RutaSalida({ cliente }: { cliente: SupabaseClient }) {
  const { salidaId } = useParams()
  const id = Number(salidaId)
  const [salida, setSalida] = useState<SalidaRuta | null | undefined>(undefined)
  const [errorCarga, setErrorCarga] = useState<string | null>(null)
  // PC-R: cada salida empieza en el taller; se puede cambiar solo para esta salida (no se recuerda).
  const [origen, setOrigen] = useState(DIRECCION_TALLER)
  const [destino, setDestino] = useState('')
  const [pidiendo, setPidiendo] = useState(false)
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const [errorForm, setErrorForm] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    cargarSalidaRuta(cliente, id)
      .then((s) => { if (vivo) setSalida(s) })
      .catch((e: Error) => { if (vivo) setErrorCarga(e.message) })
    return () => { vivo = false }
  }, [cliente, id])

  const paradas = useMemo(() => (salida ? paradasDeRuta(salida) : []), [salida])
  const aplazadas = salida ? salida.paradas.length - paradas.length : 0
  const bloqueos = useMemo(() => problemas(paradas), [paradas])

  if (errorCarga) return <section><h1>Ruta de la salida</h1><p className="error" role="alert">No se ha podido leer la salida: {errorCarga}</p></section>
  if (salida === undefined) return <p className="suave">Cargando…</p>
  if (salida === null) return <section><h1>Ruta de la salida</h1><p>No existe la salida {salidaId}.</p><p><Link to="/salidas">← Salidas</Link></p></section>

  async function pedir(ev: FormEvent) {
    ev.preventDefault()
    setErrorForm(null)
    const mO = motivoDireccionNoValida(origen)
    if (mO) { setErrorForm(`Salida desde: ${mO}`); return }
    if (destino.trim()) {
      const mD = motivoDireccionNoValida(destino)
      if (mD) { setErrorForm(`Vuelta a: ${mD}`); return }
    }
    setPidiendo(true)
    setResultado(null)
    const r = await pedirRuta(cliente, origen, destino || null, paradas)
    setPidiendo(false)
    setResultado(r)
  }

  const demasiadas = bloqueos.find((b) => b.tipo === 'demasiadas')
  const direcciones = bloqueos.filter((b): b is Extract<typeof b, { tipo: 'direccion' }> => b.tipo === 'direccion')

  return (
    <section className="ruta-salida">
      <p className="suave"><Link to={`/salidas/${salida.id}`}>← Salida {salida.id}</Link></p>
      <TituloSeccion etiqueta="Ruta con Google" titulo={`Salida ${salida.id} · ${fechaCorta(salida.fecha)}`}
        sub="A Google solo van direcciones: nada de teléfonos, emails, NIF ni notas. Cada dirección se busca dentro de su código postal." />

      {bloqueos.some((b) => b.tipo === 'sin_paradas') ? (
        <p>Esta salida no tiene paradas para ordenar{aplazadas ? ' (todas están aplazadas)' : ''}.</p>
      ) : demasiadas ? (
        <p className="error" role="alert">
          Esta salida tiene {demasiadas.tipo === 'demasiadas' ? demasiadas.total : ''} paradas y Google ordena como mucho {MAX_PARADAS} por
          ruta. Quita paradas o reparte la salida en dos para pedir la ruta.
        </p>
      ) : direcciones.length > 0 ? (
        <div className="error" role="alert">
          <p>No se puede pedir la ruta: {direcciones.length === 1 ? 'una parada no tiene' : `${direcciones.length} paradas no tienen`} una dirección válida.</p>
          <ul>
            {direcciones.map((d) => (
              <li key={d.parada.id}>
                Parada {d.numero} ({d.parada.etiqueta || d.parada.plan_id}): {d.motivo}.{' '}
                {d.parada.centro_id != null && <Link to={`/datos/centros/${d.parada.centro_id}`}>Ver la ficha del centro</Link>}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <form className="bloque ruta-form" onSubmit={(ev) => void pedir(ev)} aria-label="Pedir ruta">
          <label className="campo">Salida desde
            <input value={origen} onChange={(e) => setOrigen(e.target.value)} placeholder="Dirección del taller" autoComplete="street-address" />
          </label>
          {origen.trim() !== DIRECCION_TALLER && (
            <p className="suave pequeno"><button type="button" className="enlace" onClick={() => setOrigen(DIRECCION_TALLER)}>Salir desde el taller</button></p>
          )}
          <label className="campo">Vuelta a (si no es la misma)
            <input value={destino} onChange={(e) => setDestino(e.target.value)} placeholder="Igual que la salida" aria-describedby="vuelta-ayuda" />
          </label>
          <p id="vuelta-ayuda" className="suave pequeno">Vacío: vuelve {origen.trim() === DIRECCION_TALLER ? 'al taller' : 'a la dirección de salida'}.</p>
          <div className="botones">
            <button type="submit" disabled={pidiendo || !origen.trim()}>{pidiendo ? 'Pidiendo a Google…' : `Ordenar ${paradas.length} ${paradas.length === 1 ? 'parada' : 'paradas'} con Google`}</button>
          </div>
          {errorForm && <p className="error" role="alert">{errorForm}</p>}
        </form>
      )}
      {paradas.length > 0 && (
        <p className="ruta-siguiente">
          <Link className="boton secundario" to={`/pedidos/preparar?planes=${encodeURIComponent([...new Set(paradas.map((p) => p.plan_id))].join(','))}`}>
            Preparar pedidos de esta salida ({new Set(paradas.map((p) => p.plan_id)).size})
          </Link>
        </p>
      )}
      <VisitasPorAvisar cliente={cliente} de={{ salidaId: salida.id }} titulo="Avisar a los clientes" />
      {aplazadas > 0 && <p className="suave pequeno">{aplazadas === 1 ? 'Una parada aplazada no entra' : `${aplazadas} paradas aplazadas no entran`} en la ruta.</p>}

      {resultado && 'error' in resultado && <p className="error" role="alert">{resultado.error}</p>}

      {resultado && !('error' in resultado) && resultado.origen === 'GOOGLE' && (
        <div className="bloque ruta-resultado">
          <h2>Orden calculado por Google</h2>
          <p className="ruta-cifras">
            {[textoDuracion(resultado.duracion_segundos) && `Tiempo conduciendo: ${textoDuracion(resultado.duracion_segundos)}`,
              textoDistancia(resultado.distancia_metros) && `Distancia: ${textoDistancia(resultado.distancia_metros)}`]
              .filter(Boolean).join(' · ') || 'Google no ha dado tiempo ni distancia.'}
          </p>
          {resultado.avisos.length > 0 && (
            <div className="aviso-linea" role="alert" data-testid="avisos-direcciones">
              <p><strong>Revisa {resultado.avisos.length === 1 ? 'esta dirección' : 'estas direcciones'} antes de salir:</strong></p>
              <ul>
                {resultado.avisos.map((a) => <li key={a.donde}><strong>{a.donde}:</strong> {a.motivo}.</li>)}
              </ul>
            </div>
          )}
          {resultado.nota && <p className="suave pequeno" role="status">{resultado.nota}.</p>}
          <ListaParadas paradas={resultado.orden} etiqueta="Orden de Google" />
          <p className="suave pequeno">El orden de la salida no cambia: si te vale, ajústalo en la salida con ↑ ↓.</p>
          <TramosMaps tramos={resultado.tramos} />
        </div>
      )}

      {resultado && !('error' in resultado) && resultado.origen === 'SIN_GOOGLE' && (
        <div className="bloque ruta-resultado">
          <p className="aviso-linea" role="status"><strong>Sin Google.</strong> {resultado.motivo}. Esto NO es un orden calculado por Google.</p>
          <h2>Orden de la salida (sin optimizar)</h2>
          <ListaParadas paradas={resultado.orden} etiqueta="Orden de la salida" />
          <TramosMaps tramos={resultado.tramos} />
        </div>
      )}
    </section>
  )
}
