// Oficina: llamadas del día anterior (#27). Marcar cada visita como confirmada, sin respuesta o
// aplazada; la aplazada se reprograma enlazada y sigue visible. Las demás conservan su cita.
import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { aplazar, cargarLlamadas, marcar, type ParadaLlamada, type SalidaLlamadas } from '../lib/llamadas'
import { hoyEnEspana, sumarDias } from '../lib/fechas'
import { fechaCorta } from '../lib/vencimientos'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { textoPedido, usePedidosHechos } from '../lib/pedidoParada'

const ACCION: Record<string, string> = {
  RECOGIDA: 'Recogida', ENTREGA: 'Entrega', MANTENIMIENTO_CENTRO: 'Mantenimiento en el centro', REPARACION: 'Reparación', PRESUPUESTO: 'Presupuesto',
}
const CONFIRMACION: Record<string, { texto: string; clase: string }> = {
  PENDIENTE: { texto: 'Por llamar', clase: 'estado-gris' },
  CONFIRMADA: { texto: 'Confirmada', clase: 'estado-verde' },
  SIN_RESPUESTA: { texto: 'Sin respuesta', clase: 'estado-ambar' },
  APLAZADA: { texto: 'Aplazada', clase: 'estado-azul' },
}

function telefono(t: string | null) {
  const n = (t ?? '').replace(/[^\d+]/g, '')
  return n.length >= 6 ? `tel:${n}` : null
}

function FormAplazar({ p, onAplazar, onCancelar }: {
  p: ParadaLlamada; onAplazar: (f: { fecha: string; cita_hora: string | null; notas: string | null }) => Promise<void>; onCancelar: () => void
}) {
  const [fecha, setFecha] = useState('')
  const [hora, setHora] = useState(p.cita_hora?.slice(0, 5) ?? '')
  const [notas, setNotas] = useState('')
  const [enviando, setEnviando] = useState(false)
  return (
    <form className="form-aplazar" aria-label={`Aplazar parada ${p.plan_id}`}
          onSubmit={async (e) => { e.preventDefault(); setEnviando(true); await onAplazar({ fecha, cita_hora: hora || null, notas: notas || null }); setEnviando(false) }}>
      <label className="campo">Nueva fecha<input type="date" required value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
      <label className="campo">Hora<input type="time" value={hora} onChange={(e) => setHora(e.target.value)} /></label>
      <label className="campo crece">Nota<input value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Motivo o aviso para el técnico" /></label>
      <div className="botones">
        <button type="submit" disabled={enviando || !fecha}>Guardar aplazamiento</button>
        <button type="button" className="secundario" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  )
}

export function Llamadas({ cliente }: { cliente: SupabaseClient }) {
  const [params, setParams] = useSearchParams()
  const fecha = params.get('fecha') ?? sumarDias(hoyEnEspana(), 1)
  const [salidas, setSalidas] = useState<SalidaLlamadas[] | null>(null)
  const [tecnicos, setTecnicos] = useState<Map<string, string>>(new Map())
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [aplazando, setAplazando] = useState<number | null>(null)
  const [ocupado, setOcupado] = useState<number | null>(null)

  const leer = useCallback(async () => {
    try {
      const [s, t] = await Promise.all([
        cargarLlamadas(cliente, fecha),
        cliente.from('usuarios').select('id, nombre').eq('rol', 'tecnico').then((r) => (r.data ?? []) as { id: string; nombre: string }[]),
      ])
      setSalidas(s)
      setTecnicos(new Map(t.map((x) => [x.id, x.nombre])))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [cliente, fecha])
  useEffect(() => { setSalidas(null); void leer() }, [leer])

  async function hacer(id: number, accion: () => Promise<unknown>, ok: string) {
    setOcupado(id)
    setAviso(null)
    try {
      await accion()
      setAviso(ok)
      setAplazando(null)
      await leer()
    } catch (e) {
      setError(`No se ha podido guardar: ${(e as Error).message}`)
    } finally {
      setOcupado(null)
    }
  }

  const todas = salidas?.flatMap((s) => s.paradas) ?? []
  // Pedido hecho o sin hacer: se puede hacer antes o después de llamar; solo se avisa.
  const pedidos = usePedidosHechos(cliente, todas)
  const porLlamar = todas.filter((p) => p.confirmacion === 'PENDIENTE' || p.confirmacion === 'SIN_RESPUESTA').length

  return (
    <section className="llamadas">
      <div className="titulo-con-accion">
        <TituloSeccion etiqueta="Confirmar visitas" titulo="Llamadas" />
        <label className="campo">Visitas del
          <input type="date" value={fecha} onChange={(e) => setParams(e.target.value ? { fecha: e.target.value } : {}, { replace: true })} />
        </label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {aviso && <p className="aviso-linea" role="status">{aviso}</p>}
      {salidas === null && !error && <p className="suave">Cargando…</p>}
      {salidas && salidas.length === 0 && (
        <p>No hay salidas el {fechaCorta(fecha)}. <Link to={`/salidas?desde=${fecha}&hasta=${fecha}`}>Ver salidas de esa fecha</Link></p>
      )}
      {salidas && salidas.length > 0 && <p className="suave">{porLlamar === 0 ? 'Todas las visitas están confirmadas o aplazadas.' : `${porLlamar} por llamar o sin respuesta.`}</p>}
      {salidas?.map((s) => (
        <div key={s.id} className="bloque-salida">
          <h2>Salida {s.id} · {s.tecnico_id ? tecnicos.get(s.tecnico_id) ?? 'Técnico' : 'Sin técnico'}</h2>
          <ol className="paradas-edicion">
            {s.paradas.map((p) => {
              const conf = CONFIRMACION[p.confirmacion] ?? CONFIRMACION.PENDIENTE
              const tel = telefono(p.telefono)
              const movil = telefono(p.telefono_movil)
              const aplazada = p.confirmacion === 'APLAZADA'
              const sinVisitaNueva = aplazada && !p.aplazada_a
              return (
                <li key={p.id} aria-label={`Parada ${p.plan_id}`} className={aplazada ? 'aplazada' : undefined}>
                  <div className="parada-datos">
                    <div>
                      <strong>{p.orden}. {ACCION[p.accion] ?? p.accion}{p.cita_hora ? ` · ${p.cita_hora.slice(0, 5)}` : ''}</strong>{' '}
                      <span className={`estado ${conf.clase}`}>{conf.texto}</span>
                      {(() => { const m = textoPedido(pedidos, p); return m && <>{' '}<span className={`estado ${m.clase}`}>{m.texto}</span></> })()}
                    </div>
                    <div><span className="mono">{p.plan_id}</span> {p.cliente}{p.centro ? ` · ${p.centro}` : ''}</div>
                    <div className="suave">
                      {tel ? <a href={tel}>{p.telefono}</a> : !movil && 'Sin teléfono'}
                      {movil && <>{tel ? ' · ' : ''}<a href={movil}>Móvil {p.telefono_movil}</a></>}
                      {p.contacto ? ` · ${p.contacto}` : ''}
                    </div>
                    {p.horario && <div className="parada-horario"><strong>Horario:</strong> {p.horario}</div>}
                    {p.comentario_tecnico && <div className="parada-comentario"><strong>Comentario para el técnico:</strong> {p.comentario_tecnico}</div>}
                    {p.comentario_administracion && <div className="parada-comentario"><strong>Comentario para administración:</strong> {p.comentario_administracion}</div>}
                    {p.viene_de && <div className="enlace-aplazada">Aplazada desde el {fechaCorta(p.viene_de)}</div>}
                    {p.aplazada_a && <div className="enlace-aplazada">Aplazada al {fechaCorta(p.aplazada_a.fecha)} (salida {p.aplazada_a.salida_id})</div>}
                    {p.otras_aplazadas.length > 0 && (
                      <div className="aviso" role="alert">
                        Tiene más de una visita nueva: {p.otras_aplazadas.map((o) => `${fechaCorta(o.fecha)} (salida ${o.salida_id})`).join(', ')}. Revísalas en Salidas.
                      </div>
                    )}
                    {sinVisitaNueva && aplazando !== p.id && (
                      <div className="aviso">Aplazada sin visita nueva: un intento anterior no terminó. Vuelve a aplazarla.</div>
                    )}
                    {p.notas && <div className="parada-notas">{p.notas}</div>}
                    {aplazando === p.id && (
                      <FormAplazar p={p} onCancelar={() => setAplazando(null)}
                        onAplazar={(f) => hacer(p.id, () => aplazar(cliente, p, s.tecnico_id, f), `Visita aplazada al ${fechaCorta(f.fecha)}.`)} />
                    )}
                  </div>
                  {sinVisitaNueva && aplazando !== p.id && (
                    <div className="botones columna">
                      <button disabled={ocupado === p.id} onClick={() => setAplazando(p.id)}>Aplazar</button>
                    </div>
                  )}
                  {!aplazada && aplazando !== p.id && (
                    <div className="botones columna">
                      <button disabled={ocupado === p.id || p.confirmacion === 'CONFIRMADA'}
                              onClick={() => void hacer(p.id, () => marcar(cliente, p.id, 'CONFIRMADA'), 'Visita confirmada.')}>Confirmada</button>
                      <button className="secundario" disabled={ocupado === p.id || p.confirmacion === 'SIN_RESPUESTA'}
                              onClick={() => void hacer(p.id, () => marcar(cliente, p.id, 'SIN_RESPUESTA'), 'Anotado: sin respuesta.')}>Sin respuesta</button>
                      <button className="secundario" disabled={ocupado === p.id} onClick={() => setAplazando(p.id)}>Aplazar</button>
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
        </div>
      ))}
    </section>
  )
}
