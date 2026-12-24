// Oficina: avisar y confirmar visitas (#27; avisos por teléfono, WhatsApp y correo, administración 23/12/2026).
// Las visitas de los próximos días, por día y salida: si el cliente está avisado y qué ha respondido son dos cosas aparte.
// La app no envía nada: abre WhatsApp o el correo y la persona envía. Aplazar reprograma la visita enlazada, como siempre.
// La ruta sigue siendo /llamadas.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cargarLlamadas } from '../lib/llamadas'
import { conAvisos, GRUPOS, grupoDe, type Grupo, type VisitaAviso, type VisitasLeidas } from '../lib/avisoVisita'
import { diaTexto } from '../lib/plantillasAviso'
import { lineaAplazamiento } from '../lib/posponer'
import { useSesion } from '../lib/sesion'
import { hoyEnEspana, sumarDias } from '../lib/fechas'
import { fechaCorta } from '../lib/vencimientos'
import { CabeceraFicha, FichaV2, FilaFicha } from '../componentes/ficha/PiezasFicha'
import { Insignia } from '../componentes/ui/Piezas'
import { AvisarVisita, SIN_ANOTAR } from '../componentes/avisar/AvisarVisita'
import { DetalleAviso, InsigniasVisita } from '../componentes/avisar/EstadoVisita'
import { enlaceLlamar } from '../lib/contactoAviso'
import { textoPedido, usePedidosHechos, type PedidosHechos } from '../lib/pedidoParada'

const ACCION: Record<string, string> = {
  RECOGIDA: 'Recogida', ENTREGA: 'Entrega', MANTENIMIENTO_CENTRO: 'Mantenimiento en el centro', REPARACION: 'Reparación', PRESUPUESTO: 'Presupuesto',
}
const FECHA = /^\d{4}-\d{2}-\d{2}$/
/** Días que se enseñan de entrada, contando hoy. */
const DIAS = 7
const MAX_DIAS = 62

const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

export function Llamadas({ cliente }: { cliente: SupabaseClient }) {
  const { estado: sesion } = useSesion()
  const usuarioId = sesion.tipo === 'dentro' ? sesion.perfil.id : ''
  const rol = sesion.tipo === 'dentro' ? sesion.perfil.rol : ''
  const [params, setParams] = useSearchParams()
  const hoy = hoyEnEspana()
  const de = (n: string) => { const v = params.get(n); return v && FECHA.test(v) ? v : null }
  // «fecha»: un solo día (enlaces de siempre).
  const desde = de('fecha') ?? de('desde') ?? hoy
  const pedida = de('fecha') ?? de('hasta') ?? sumarDias(desde, DIAS - 1)
  const hasta = pedida < desde ? desde : pedida > sumarDias(desde, MAX_DIAS) ? sumarDias(desde, MAX_DIAS) : pedida
  const ver = GRUPOS.find((g) => g.valor === params.get('ver'))?.valor ?? null
  const [leidas, setLeidas] = useState<VisitasLeidas | null>(null)
  const [tecnicos, setTecnicos] = useState<Map<string, string>>(new Map())
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const turno = useRef(0)

  const leer = useCallback(async () => {
    const mio = ++turno.current
    try {
      const [s, t] = await Promise.all([
        cargarLlamadas(cliente, desde, hasta, true).then((x) => conAvisos(cliente, x, hoyEnEspana())),
        cliente.from('usuarios').select('id, nombre').eq('rol', 'tecnico').then((r) => (r.data ?? []) as { id: string; nombre: string }[]),
      ])
      if (mio !== turno.current) return
      setLeidas(s)
      setTecnicos(new Map(t.map((x) => [x.id, x.nombre])))
      setError(null)
    } catch (e) {
      if (mio === turno.current) setError(`No se han podido leer las visitas: ${(e as Error).message}`)
    }
  }, [cliente, desde, hasta])
  useEffect(() => { setLeidas(null); setAviso(null); void leer(); return () => { turno.current++ } }, [leer])

  const todas = useMemo(() => leidas?.salidas.flatMap((s) => s.paradas) ?? [], [leidas])
  // Pedido hecho o sin hacer: se puede hacer antes o después de avisar; solo se informa.
  const pedidos = usePedidosHechos(cliente, todas)
  const cuantas = (g: Grupo) => todas.filter((p) => grupoDe(p) === g).length
  const porAvisar = cuantas('SIN_AVISAR') + cuantas('SIN_RESPUESTA')

  const periodo = (d: string, h: string) => {
    const p = new URLSearchParams(params)
    for (const k of ['fecha', 'desde', 'hasta']) p.delete(k)
    if (d === h) p.set('fecha', d)
    else if (d !== hoy || h !== sumarDias(hoy, DIAS - 1)) { p.set('desde', d); p.set('hasta', h) }
    setParams(p, { replace: true })
  }
  const filtrar = (g: Grupo) => {
    const p = new URLSearchParams(params)
    if (ver === g) p.delete('ver'); else p.set('ver', g)
    setParams(p, { replace: true })
  }

  const dias = [...new Set(leidas?.salidas.map((s) => s.fecha) ?? [])]
  const visibles = (ps: VisitaAviso[]) => (ver ? ps.filter((p) => grupoDe(p) === ver) : ps)
  const tarjeta = (v: VisitaAviso) => leidas && (
    <TarjetaVisita key={v.id} v={v} disponible={leidas.disponible} pedidos={pedidos}>
      <AvisarVisita cliente={cliente} usuarioId={usuarioId} rol={rol} visita={v} disponible={leidas.disponible}
        alCambiar={async (t) => { await leer(); setAviso(t) }} />
    </TarjetaVisita>
  )
  const rapidos = [['Hoy', hoy, hoy], ['Mañana', sumarDias(hoy, 1), sumarDias(hoy, 1)], [`${DIAS} días`, hoy, sumarDias(hoy, DIAS - 1)]]

  return (
    <FichaV2>
      <div className="av-pantalla">
        <CabeceraFicha etiqueta="Planificar" titulo="Avisar y confirmar visitas"
          secundaria="Avisa por teléfono, WhatsApp o correo y anota lo que responde el cliente. La app no envía nada por su cuenta."
          datos={null}
          accion={(
            <div className="av-periodo" role="group" aria-label="Qué días">
              <div className="av-rapidos">
                {rapidos.map(([t, d, h]) => <button key={t} type="button" aria-pressed={desde === d && hasta === h} onClick={() => periodo(d, h)}>{t}</button>)}
              </div>
              <label className="campo">Desde<input type="date" value={desde} onChange={(e) => e.target.value && periodo(e.target.value, e.target.value > hasta ? e.target.value : hasta)} /></label>
              <label className="campo">Hasta<input type="date" value={hasta} min={desde} onChange={(e) => e.target.value && periodo(desde, e.target.value < desde ? desde : e.target.value)} /></label>
            </div>
          )} />

        <div className="av-filtros" role="group" aria-label="Filtrar por situación">
          {GRUPOS.map((g) => (
            <button key={g.valor} type="button" aria-pressed={ver === g.valor} onClick={() => filtrar(g.valor)}>
              <span>{g.texto}</span> <strong>{leidas ? cuantas(g.valor) : '—'}</strong>
            </button>
          ))}
        </div>

        {error && <p className="error" role="alert">{error}</p>}
        {aviso && <p className="av-hecho av-fijo" role="status">{aviso}</p>}
        {leidas && !leidas.disponible && <FilaFicha tono="aviso">{SIN_ANOTAR}</FilaFicha>}
        {leidas === null && !error && <p className="suave">Cargando…</p>}
        {leidas && leidas.salidas.length === 0 && (
          <p>No hay salidas {desde === hasta ? `el ${fechaCorta(desde)}` : `del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`}.{' '}
            <Link to={`/salidas?desde=${desde}&hasta=${hasta}`}>{desde === hasta ? 'Ver salidas de esa fecha' : 'Ver salidas de esos días'}</Link></p>
        )}
        {leidas && todas.length > 0 && (
          <p className="av-resumen">
            {ver ? <>{visibles(todas).length} de {todas.length} visitas. <button type="button" className="av-enlace" onClick={() => filtrar(ver)}>Ver todas</button></>
              : porAvisar === 0 ? 'Todas las visitas están avisadas, confirmadas o aplazadas.' : `${porAvisar} por avisar o sin respuesta, de ${todas.length} ${todas.length === 1 ? 'visita' : 'visitas'}.`}
          </p>
        )}

        {leidas && leidas.canceladas.length > 0 && (!ver || ver === 'SIN_AVISAR') && (
          <section className="av-dia" aria-label="Canceladas por avisar">
            <h2>Canceladas que ya se habían avisado</h2>
            <p className="suave">El cliente nos espera: dile que no iremos.</p>
            <ol className="av-visitas">{leidas.canceladas.map(tarjeta)}</ol>
          </section>
        )}
        {dias.map((dia) => {
          const salidas = leidas!.salidas.filter((s) => s.fecha === dia && visibles(s.paradas).length > 0)
          if (salidas.length === 0) return null
          return (
            <section key={dia} className="av-dia" aria-label={mayuscula(diaTexto(dia))}>
              <h2>{mayuscula(diaTexto(dia))}{dia === hoy ? ' · hoy' : dia === sumarDias(hoy, 1) ? ' · mañana' : ''}</h2>
              {salidas.map((s) => (
                <div key={s.id} className="av-salida">
                  <h3><Link to={`/salidas/${s.id}`}>Salida {s.id}</Link> · {s.tecnico_id ? tecnicos.get(s.tecnico_id) ?? 'Técnico' : 'Sin técnico'}</h3>
                  <ol className="av-visitas">{visibles(s.paradas).map(tarjeta)}</ol>
                </div>
              ))}
            </section>
          )
        })}
      </div>
    </FichaV2>
  )
}

function TarjetaVisita({ v, disponible, pedidos, children }: { v: VisitaAviso; disponible: boolean; pedidos: PedidosHechos | null; children: ReactNode }) {
  const tel = enlaceLlamar(v.telefono)
  const movil = enlaceLlamar(v.telefono_movil)
  const aplazada = v.confirmacion === 'APLAZADA'
  const pedido = v.cancelada ? null : textoPedido(pedidos, v)
  const linea = lineaAplazamiento(v)
  return (
    <li aria-label={`Parada ${v.plan_id}`} className={`av-visita${v.aviso.estado === 'CAMBIO' ? ' cambio' : ''}`}>
      <div className="av-hora">
        {v.cancelada && <span>{diaTexto(v.fecha)}</span>}
        <strong>{v.cita_hora ? v.cita_hora.slice(0, 5).replace(/^0/, '') : 'Sin hora'}</strong>
      </div>
      <div className="av-datos">
        <div className="av-cab">
          <p className="av-cliente">{v.cliente || 'Sin cliente'}</p>
          <InsigniasVisita v={v} disponible={disponible} />
        </div>
        <p>{v.centro}</p>
        <p className="av-que"><strong>{ACCION[v.accion] ?? v.accion}</strong>{v.equipos ? ` · ${v.equipos}` : ''}</p>
        <p className="av-contacto">
          {v.contacto && <span>{v.contacto}</span>}
          {tel && <a href={tel}>{v.telefono}</a>}
          {movil && <a href={movil}>Móvil {v.telefono_movil}</a>}
          {!tel && !movil && <span>Sin teléfono</span>}
          {v.correo && <span>{v.correo}</span>}
          <Link to={`/planes/${v.plan_id}`}>Plan {v.plan_id}</Link>
          {pedido && <Insignia tono={pedido.clase === 'estado-verde' ? 'ok' : 'neutra'}>{pedido.texto}</Insignia>}
        </p>
        {v.horario && <p className="av-comentario"><strong>Horario:</strong> {v.horario}</p>}
        {v.comentario_tecnico && <p className="av-comentario"><strong>Comentario para el técnico:</strong> {v.comentario_tecnico}</p>}
        {v.comentario_administracion && <p className="av-comentario"><strong>Comentario para administración:</strong> {v.comentario_administracion}</p>}
        {v.notas && <p className="av-comentario"><strong>Nota de la visita:</strong> {v.notas}</p>}
        {v.cancelada && v.cancelada_motivo && <p className="av-comentario"><strong>Motivo:</strong> {v.cancelada_motivo}</p>}
        {v.viene_de && <p className="av-enlazada">Aplazada desde el {fechaCorta(v.viene_de)}</p>}
        {v.aplazada_a && <p className="av-enlazada">Aplazada al {fechaCorta(v.aplazada_a.fecha)} (salida {v.aplazada_a.salida_id})</p>}
        {v.otras_aplazadas.length > 0 && (
          <p className="av-error" role="alert">
            Tiene más de una visita nueva: {v.otras_aplazadas.map((o) => `${fechaCorta(o.fecha)} (salida ${o.salida_id})`).join(', ')}. Revísalas en Salidas.
          </p>
        )}
        {linea && <p className="av-comentario">{linea}</p>}
        {aplazada && !v.aplazada_a && (
          <p className="av-cambio">{v.aplazada_motivo ? 'Pospuesta sin nueva fecha: pon la nueva fecha.'
            : 'Aplazada sin visita nueva: un intento anterior no terminó. Vuelve a aplazarla.'}</p>
        )}
        {v.aviso.estado !== 'EN_LA_NUEVA' && <DetalleAviso v={v} />}
        {children}
      </div>
    </li>
  )
}
