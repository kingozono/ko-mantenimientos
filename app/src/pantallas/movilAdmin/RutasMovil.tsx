// «Rutas» del móvil de administración (23/12/2026): cómo va el día de cada técnico, parada a parada, con el teléfono y el mapa a mano.
// Es el «Seguimiento» del PC (lib/seguimientoRuta: se deduce de lo registrado, sin ubicación) más los contactos. Solo lectura: avisar y
// confirmar es en «Confirmar visitas»; registrar, en «Hacer esta ruta». Repositorio público: sin datos.
import { useEffect, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useActualizarEnCabecera } from '../../componentes/ActualizarCabecera'
import { CabeceraMovil, FalloLectura, LlamarYLlegar } from '../../componentes/movilAdmin/Piezas'
import { AvanceMovil } from '../../componentes/movil/PiezasMovil'
import { Insignia, type TonoInsignia } from '../../componentes/ui/Piezas'
import { leerContactosParadas, type Contacto } from '../../lib/contactosCentro'
import { hoyEnEspana, sumarDias } from '../../lib/fechas'
import { useLeer } from '../../lib/lectura'
import { fechaLarga } from '../../lib/panelPc'
import {
  cargarSeguimiento, horaEspana, textoAvisoSinRegistros, textoConfirmacion, textoPosicion, textoProgreso, type GrupoSeg, type VisitaSeg,
} from '../../lib/seguimientoRuta'
import { codigoTrabajo } from '../../lib/trabajoCodigo'

const ACCION: Record<string, string> = {
  RECOGIDA: 'Recogida', ENTREGA: 'Entrega', MANTENIMIENTO_CENTRO: 'Mantenimiento en el centro', REPARACION: 'Reparación', PRESUPUESTO: 'Presupuesto',
}

function estadoVisita(v: VisitaSeg): { tono: TonoInsignia; texto: string } {
  const hora = v.registradaEn ? ` ${horaEspana(v.registradaEn)}` : ''
  if (v.estado === 'completa') return { tono: 'ok', texto: `Hecha${hora}` }
  if (v.estado === 'parcial') return { tono: 'aviso', texto: `A medias${hora}` }
  if (v.estado === 'sin_detalle') return { tono: 'info', texto: `Registrada${hora}` }
  return { tono: v.confirmacion === 'CONFIRMADA' ? 'info' : v.confirmacion === 'SIN_RESPUESTA' ? 'aviso' : 'neutra', texto: textoConfirmacion(v.confirmacion) }
}

export function RutasMovil({ cliente }: { cliente: SupabaseClient }) {
  const [params, setParams] = useSearchParams()
  const hoy = hoyEnEspana()
  const pedida = params.get('fecha') ?? ''
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(pedida) ? pedida : hoy
  const ir = (f: string) => setParams(f === hoy || !f ? {} : { fecha: f }, { replace: true })
  const [vez, setVez] = useState(0)
  const leer = () => setVez((n) => n + 1)
  const dia = useLeer(() => cargarSeguimiento(cliente, fecha), fecha, vez)
  const grupos = dia.datos?.grupos ?? []
  const ids = grupos.flatMap((g) => g.visitas.map((v) => v.id))
  const contactos = useLeer(() => leerContactosParadas(cliente, ids), `${fecha}|${ids.join(',')}`, vez)
  const enCabecera = useActualizarEnCabecera(leer, dia.leyendo)
  const hechas = grupos.reduce((n, g) => n + g.hechas, 0), total = grupos.reduce((n, g) => n + g.total, 0)

  // Desde «Hoy» se llega con el técnico en la dirección (#…): se baja hasta su ruta.
  const { hash } = useLocation()
  const listo = dia.datos !== null
  useEffect(() => {
    if (listo && hash) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView?.({ block: 'start' })
  }, [listo, hash])

  return (
    <div className="ma fv">
      <CabeceraMovil titulo="Rutas" sub={dia.datos && total > 0 ? `${fecha === hoy ? 'Hoy' : fechaLarga(fecha)} · ${textoProgreso(hechas, total)}` : fechaLarga(fecha)}>
        <div className="ma-dias" role="group" aria-label="Día">
          <button type="button" className="secundario" aria-label="Día anterior" onClick={() => ir(sumarDias(fecha, -1))}>←</button>
          <input type="date" aria-label="Elegir día" value={fecha} onChange={(e) => { if (e.target.value) ir(e.target.value) }} />
          <button type="button" className="secundario" aria-label="Día siguiente" onClick={() => ir(sumarDias(fecha, 1))}>→</button>
          {fecha !== hoy && <button type="button" className="secundario" onClick={() => ir(hoy)}>Hoy</button>}
        </div>
      </CabeceraMovil>
      {!enCabecera && <button type="button" className="secundario" onClick={leer} disabled={dia.leyendo}>Actualizar</button>}
      {dia.error && <FalloLectura que="han podido leer las rutas" error={dia.error} conAnterior={dia.datos !== null} alReintentar={leer} />}
      {contactos.error && <FalloLectura que="han podido leer los teléfonos y las direcciones" error={contactos.error} conAnterior={contactos.datos !== null} alReintentar={leer} />}
      {!dia.datos && !dia.error && <p className="ma-pie">Leyendo…</p>}
      {dia.datos && grupos.length === 0 && (
        <section className="ma-zona ma-vacio">
          <p>{fecha === hoy ? 'Hoy no hay ninguna salida.' : 'Ese día no hay ninguna salida.'}</p>
          <Link className="boton" to="/salidas/nueva">Preparar salida</Link>
        </section>
      )}
      {grupos.map((g) => (
        <RutaTecnico key={g.clave} g={g} fecha={fecha} hoy={hoy} contactos={contactos.datos}
          tecnico={g.tecnicoId ? dia.datos!.tecnicos[g.tecnicoId] ?? 'Técnico' : 'Sin técnico'} />
      ))}
      <nav className="ma-enlaces" aria-label="Más de rutas">
        <Link to={`/llamadas?fecha=${fecha >= hoy ? fecha : hoy}`}>Avisar y confirmar visitas</Link>
        <Link to="/salidas">Todas las salidas</Link>
      </nav>
      {dia.datos && grupos.length > 0 && <p className="ma-nota">Se deduce de lo que registra cada técnico; no es su ubicación. Leído a las {horaEspana(dia.datos.leidoEn)}.</p>}
    </div>
  )
}

function RutaTecnico({ g, tecnico, fecha, hoy, contactos }: { g: GrupoSeg; tecnico: string; fecha: string; hoy: string; contactos: Map<number, Contacto> | null }) {
  const siguiente = g.visitas.find((v) => !v.hecha)?.id
  return (
    <section className="ma-zona ma-tecnico" id={g.clave} aria-label={`Ruta de ${tecnico}`}>
      <div className="ma-zona-cab"><h2>{tecnico}</h2><span className="ma-ruta-cifra">{g.hechas} de {g.total}</span></div>
      <AvanceMovil hechos={g.hechas} total={g.total} texto={fecha < hoy ? textoProgreso(g.hechas, g.total) : textoPosicion(g.posicion)} />
      {fecha === hoy && g.avisoSinRegistros !== null && <p className="aviso-linea" role="status">{textoAvisoSinRegistros(g.avisoSinRegistros)}</p>}
      {g.visitas.length === 0 ? <p className="ma-pie">Sin paradas.</p> : (
        <ol className="ma-paradas">
          {g.visitas.map((v, i) => <Parada key={v.id} v={v} n={i + 1} siguiente={fecha === hoy && v.id === siguiente} c={contactos?.get(v.id) ?? null} />)}
        </ol>
      )}
      {g.aplazadas.length > 0 && <p className="suave">Aplazadas: {g.aplazadas.map((a) => a.etiqueta || `parada ${a.id}`).join(', ')}.</p>}
      <div className="ma-botones">
        {g.tecnicoId && fecha >= hoy && g.total > 0 && <Link className="boton secundario" to={`/ruta?vista=mi-ruta&tecnico=${g.tecnicoId}&fecha=${fecha}`}>Hacer esta ruta</Link>}
        {g.salidas.map((s) => <Link key={s.id} className="boton secundario" to={`/salidas/${s.id}`}>{g.salidas.length > 1 ? `Abrir la salida ${s.id}` : 'Abrir la salida'}</Link>)}
      </div>
    </section>
  )
}

function Parada({ v, n, siguiente, c }: { v: VisitaSeg; n: number; siguiente: boolean; c: Contacto | null }) {
  const e = estadoVisita(v)
  const nombre = v.etiqueta || `Plan ${v.planId}`
  return (
    <li className={`ma-parada${v.hecha ? ' hecha' : ''}${siguiente ? ' siguiente' : ''}`} aria-current={siguiente ? 'step' : undefined}>
      <span className="ma-num" aria-hidden="true">{v.hecha ? '✓' : n}</span>
      <div className="ma-parada-texto">
        <p className="ma-parada-linea"><span>{v.cita ?? 'Sin hora'} · {ACCION[v.accion] ?? v.accion}</span><Insignia tono={e.tono}>{e.texto}</Insignia></p>
        <Link className="ma-parada-nombre" to={v.trabajoId != null ? `/trabajos/${v.trabajoId}` : `/planes/${v.planId}`}
          aria-label={`${nombre}: ${v.trabajoId != null ? `abrir el trabajo ${codigoTrabajo(v.trabajoId)}` : `abrir el plan ${v.planId}`}`}>
          {siguiente && <span className="ma-sig">Siguiente</span>}{nombre}</Link>
        {c?.cliente && c.cliente !== nombre && <span>{c.cliente}</span>}
        {!v.hecha && c?.direccion && <span className="suave">{c.direccion}</span>}
        {!v.hecha && v.detalle && <span className="suave">{v.detalle}</span>}
        {!v.hecha && c && <div className="ma-botones"><LlamarYLlegar telefono={c.telefono} direccion={c.direccion} quien={nombre} /></div>}
        {!v.hecha && c && !c.telefono && <span className="suave">Sin teléfono en la ficha del centro.</span>}
      </div>
    </li>
  )
}
