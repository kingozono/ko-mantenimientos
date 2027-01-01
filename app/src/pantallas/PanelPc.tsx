// Panel del PC (encargo 2, bloque 3; maqueta aprobada del 20/12, Main.dc.html): oficina y administración.
// Tres zonas, en este orden —Hoy, Me toca decidir, Se escapa—, con mantenimiento arriba. Debajo, solo donde hay algo que contar:
// «Comercial» (presupuestos) en «Me toca decidir» y «Fabricación» en «Se escapa».
// Regla 11.8: cada cifra abre la pantalla donde se resuelve, no un listado para mirar. Regla 11.7: una sola acción
// principal (Preparar salida). Los vencimientos, en una línea con enlace a la Agenda: hasta que se revisen uno a uno
// no son una tarea que se despache hoy. Solo lee lo que la base ya da (lib/panelPc.ts); cada lectura va por su lado y,
// si falla, su cifra dice que no se ha podido leer (nunca un cero). Repositorio público: sin datos.
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { hoyEnEspana } from '../lib/fechas'
import { leerConflictos, leerPanel, type ConflictoPanel, type Panel } from '../lib/paneles'
import {
  leerAvisosPorDecidir, DIAS_PRESUPUESTO, DIAS_QUIETO, TIPO_FABRICACION, fechaLarga, leerPresupuestos, leerRecogidos, leerRutasHoy, leerSalidas,
  leerSinEntrega, leerTrabajos, leerVencidos, type Contada, type RutasHoy, type Salidas, type SinEntrega, type Trabajos, type Vencidos,
} from '../lib/panelPc'
import { textoOtros } from '../lib/mapaSat'
import { useSesion } from '../lib/sesion'
import { puedeVerSeguimiento } from '../lib/seguimientoAcceso'
import { leerPorConfirmar } from '../lib/porConfirmar'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { TEXTO_SIN_PLAN } from '../lib/vencimientos'

/** null: leyendo. */
type Lectura<T> = T | { error: string } | null
const fallo = <T,>(l: Lectura<T>): l is { error: string } => l !== null && typeof l === 'object' && 'error' in (l as object)

function useLectura<T>(leer: (() => Promise<T>) | null, deps: unknown[]): Lectura<T> {
  const [l, setL] = useState<Lectura<T>>(null)
  useEffect(() => {
    if (!leer) return
    let vivo = true
    setL(null)
    leer().then((d) => { if (vivo) setL(d) }).catch((e: Error) => { if (vivo) setL({ error: e.message || 'error desconocido' }) })
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return l
}

/** Del valor leído, la cifra (o el estado de la lectura). */
function de<T>(l: Lectura<T>, f: (d: T) => number): number | 'leyendo' | { error: string } {
  if (l === null) return 'leyendo'
  if (fallo(l)) return l
  return f(l as T)
}

const dias = (n: number) => (n === 1 ? '1 día' : `${n} días`)
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

type Tono = 'hoy' | 'decidir' | 'escapa'

function Cifra({ valor, texto, sub, a, tono }: {
  valor: number | 'leyendo' | { error: string }; texto: string; sub?: ReactNode; a: string; tono: Tono
}) {
  const error = typeof valor === 'object'
  const n = typeof valor === 'number' ? valor : null
  const contenido = (
    <>
      <span className="panel-pc-valor" aria-hidden={n === null ? true : undefined}>{n ?? '—'}</span>
      <span className="panel-pc-texto">
        <strong>{texto}</strong>
        {error ? <span className="panel-pc-sub error">No se ha podido leer: {valor.error}</span>
          : valor === 'leyendo' ? <span className="panel-pc-sub">Leyendo…</span>
          : sub ? <span className="panel-pc-sub">{sub}</span> : null}
      </span>
      <svg className="panel-pc-flecha" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
    </>
  )
  const clase = `panel-pc-cifra tono-${tono}${n === 0 ? ' cero' : n !== null && tono !== 'hoy' ? ' pide' : ''}${error ? ' con-error' : ''}`
  return (
    <li>
      {a.startsWith('#') ? <a className={clase} href={a}>{contenido}</a> : <Link className={clase} to={a}>{contenido}</Link>}
    </li>
  )
}

function Zona({ titulo, sub, children }: { titulo: string; sub: string; children: ReactNode }) {
  return (
    <section className={`panel-pc-zona${titulo === 'Me toca decidir' ? ' decidir' : ''}`} aria-label={titulo}>
      <h2>{titulo}</h2>
      <p className="panel-pc-zona-sub">{sub}</p>
      {children}
    </section>
  )
}

function Grupo({ titulo, children }: { titulo: 'Mantenimiento' | 'Comercial' | 'Fabricación'; children: ReactNode }) {
  return (
    <div className="panel-pc-grupo" role="group" aria-label={titulo}>
      <p className="panel-pc-grupo-titulo">{titulo}</p>
      <ul>{children}</ul>
    </div>
  )
}

export function PanelPc({ cliente }: { cliente: SupabaseClient }) {
  const { estado: sesion } = useSesion()
  const verRutas = sesion.tipo === 'dentro' && puedeVerSeguimiento(sesion.perfil.rol)
  const hoy = hoyEnEspana()
  const panel = useLectura<Panel | null>(() => leerPanel(cliente), [cliente])
  const vencidos = useLectura<Vencidos>(() => leerVencidos(cliente), [cliente])
  const conflictos = useLectura<ConflictoPanel[]>(() => leerConflictos(cliente), [cliente])
  const rutas = useLectura<RutasHoy>(verRutas ? () => leerRutasHoy(cliente) : null, [cliente, verRutas])
  const salidas = useLectura<Salidas>(() => leerSalidas(cliente, hoy), [cliente, hoy])
  // Sin entrega asignada: la misma lectura que su pantalla (/trabajos/sin-entrega), para que el número y la lista coincidan.
  const sinEntregaValor = useLectura<SinEntrega>(() => leerSinEntrega(cliente), [cliente])
  const trabajos = useLectura<Trabajos>(() => leerTrabajos(cliente, hoy), [cliente, hoy])
  const recogidos = useLectura<Contada>(() => leerRecogidos(cliente, hoy), [cliente, hoy])
  // 01/01/2027: abiertos por el técnico, a la espera de la oficina. false: la base aún no los lleva y la cifra no sale.
  const porConfirmar = useLectura<number[] | false>(() => leerPorConfirmar(cliente).then((m) => (m ? [...m.keys()] : false)), [cliente])
  const avisosPorDecidir = useLectura<number | false>(() => leerAvisosPorDecidir(cliente), [cliente])
  const presupuestos = useLectura<Contada>(() => leerPresupuestos(cliente, hoy), [cliente, hoy])

  const ok = <T,>(l: Lectura<T>): T | null => (l !== null && !fallo(l) ? l as T : null)
  const r = ok(rutas), s = ok(salidas), t = ok(trabajos), p = ok(panel), v = ok(vencidos)
  const otrosVencidos = v && textoOtros(v.otros)
  const lista = ok(conflictos) ?? []
  const algunFallo = [panel, vencidos, conflictos, rutas, salidas, sinEntregaValor, trabajos, recogidos, presupuestos].some(fallo)
  // Un solo plan con conflictos: a su ficha, donde se decide. Varios: a la lista de abajo, que lleva a cada ficha.
  const aConflictos = lista.length === 1 && lista[0].plan_id ? `/planes/${lista[0].plan_id}` : '#conflictos'

  return (
    <section className="panel-pc fv">
      <header className="fv-cabecera">
      <div className="panel-pc-cabecera">
        <div>
          <p className="panel-pc-fecha">{fechaLarga(hoy)}</p>
          <h1>Panel</h1>
          <p className="panel-pc-lema">Lo de hoy, lo que espera una decisión tuya y lo que lleva demasiado tiempo quieto.</p>
        </div>
        <div className="panel-pc-acciones">
          <Link className="boton secundario" to="/avisos?nuevo=1">Nuevo aviso</Link>
          <Link className="boton" to="/salidas/nueva">Preparar salida</Link>
        </div>
      </div>

      <Link className="panel-pc-agenda" to="/vencimientos">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
          strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
        <span className="panel-pc-agenda-texto">
          {panel === null ? 'Leyendo los vencimientos…'
            : fallo(panel) ? <span className="error">No se han podido leer los vencimientos: {panel.error}</span>
            : p ? <><strong>{plural(p.proximos, 'plan vence', 'planes vencen')} en los próximos 45 días</strong>
                {' · '}{fallo(vencidos) ? <span className="error">No se han podido leer los vencidos: {vencidos.error}</span>
                  : v ? <>{plural(v.activos, 'vencido', 'vencidos')}{otrosVencidos && ` ${otrosVencidos}`}: se revisan uno a uno en Planes SAT</>
                  : 'leyendo los vencidos…'}</>
            : 'Sin datos de vencimientos.'}
        </span>
        <span className="panel-pc-agenda-ir">Abrir Planes SAT</span>
      </Link>
      </header>

      {algunFallo && (
        <p className="error" role="alert">Algunas cifras no se han podido leer: salen con «—» y el motivo. Las demás son correctas.</p>
      )}

      <div className="panel-pc-zonas">
        <Zona titulo="Hoy" sub="Lo que está en marcha">
          <Grupo titulo="Mantenimiento">
            {verRutas && (
              <Cifra tono="hoy" texto="Rutas en marcha" a="/ruta?vista=seguimiento" valor={de(rutas, (d) => d.enMarcha)}
                sub={r && (r.salidas === 0 ? 'No hay salidas para hoy'
                  : r.enMarcha === 0 ? `${plural(r.terminadas, 'ruta terminada', 'rutas terminadas')} hoy`
                  : `${plural(r.paradas, 'parada', 'paradas')}, ${plural(r.hechas, 'hecha', 'hechas')}`)} />
            )}
            <Cifra tono="hoy" texto="Entregas previstas" a="/ruta?vista=seguimiento&accion=ENTREGA" valor={de(salidas, (d) => d.entregasHoy)}
              sub={s && (s.entregasHoy === 0 ? 'Ninguna hoy' : `${s.entregasConfirmadas} con cita confirmada`)} />
            <Cifra tono="hoy" texto="Visitas por confirmar" a="/llamadas" valor={de(salidas, (d) => d.porConfirmar)}
              sub={s && (s.sinRespuesta > 0 ? `Para mañana · ${s.sinRespuesta} sin respuesta` : 'Para mañana')} />
          </Grupo>
        </Zona>

        <Zona titulo="Me toca decidir" sub="Espera una decisión de la oficina">
          <Grupo titulo="Mantenimiento">
            {Array.isArray(porConfirmar) && porConfirmar.length > 0 && (
              <Cifra tono="decidir" texto="Trabajos del técnico por confirmar" valor={porConfirmar.length} sub="Hasta entonces no llevan pedido"
                a={porConfirmar.length === 1 ? `/trabajos/${porConfirmar[0]}` : '#por-confirmar'} />
            )}
            {typeof avisosPorDecidir === 'number' && avisosPorDecidir > 0 && (
              <Cifra tono="decidir" texto="Avisos del cliente por decidir" valor={avisosPorDecidir} sub="Entregado, y el fallo sigue o no consta" a="/avisos" />
            )}
            <Cifra tono="decidir" texto="Trabajos sin técnico" a="/trabajos?sin_tecnico=1" valor={de(trabajos, (d) => d.sinTecnico.n)}
              sub={t && t.sinTecnico.dias != null && (t.sinTecnico.dias === 0 ? 'El más antiguo, de hoy' : `El más antiguo, de hace ${dias(t.sinTecnico.dias)}`)} />
            <Cifra tono="decidir" texto="Terminados sin entrega asignada" a="/trabajos/sin-entrega"
              valor={de(sinEntregaValor, (d) => d.trabajos)}
              sub={!fallo(sinEntregaValor) && sinEntregaValor && sinEntregaValor.trabajos > 0
                ? `${plural(sinEntregaValor.equipos, 'equipo listo', 'equipos listos')} en el taller` : undefined} />
            <Cifra tono="decidir" texto="Ficheros de pedidos sin importar" a="/pedidos" valor={de(panel, (d) => Number(d?.ficheros_sin_importar ?? 0))}
              sub={p && Number(p.pedidos_afectados) > 0 ? `${plural(Number(p.pedidos_afectados), 'pedido afectado', 'pedidos afectados')} por cambios` : 'Descargar e importar en el ERP'} />
            <Cifra tono="decidir" texto="Conflictos por decidir" a={aConflictos} valor={de(conflictos, (d) => d.reduce((x, c) => x + c.n, 0))}
              sub={lista.length > 0 ? 'Se deciden en la ficha de su plan' : undefined} />
          </Grupo>
          <Grupo titulo="Comercial">
            <Cifra tono="decidir" texto="Presupuestos sin respuesta" a="/avisos?tipo=PRESUPUESTO" valor={de(presupuestos, (d) => d.n)}
              sub={`Enviados hace más de ${DIAS_PRESUPUESTO} días`} />
          </Grupo>
        </Zona>

        <Zona titulo="Se escapa" sub="Lleva demasiado tiempo quieto">
          <Grupo titulo="Mantenimiento">
            <Cifra tono="escapa" texto="Equipos recogidos sin entrar al taller" a="/trabajos?estado=tablero&columna=camino"
              valor={de(recogidos, (d) => d.n)}
              sub={!fallo(recogidos) && recogidos && recogidos.dias != null ? `El que más, ${dias(recogidos.dias)}` : 'Desde ayer o antes'} />
            <Cifra tono="escapa" texto={`Trabajos abiertos hace más de ${DIAS_QUIETO} días`} a="/trabajos" valor={de(trabajos, (d) => d.quietos.n)}
              sub={t && t.quietos.dias != null ? `El mayor, ${dias(t.quietos.dias)}` : undefined} />
          </Grupo>
          <Grupo titulo="Fabricación">
            <Cifra tono="escapa" texto={`Fabricación abierta hace más de ${DIAS_QUIETO} días`}
              a={TIPO_FABRICACION ? `/trabajos?tipo=${encodeURIComponent(TIPO_FABRICACION)}` : '/trabajos'} valor={de(trabajos, (d) => d.fabricacion.n)}
              sub={t && t.fabricacion.dias != null ? `La mayor, ${dias(t.fabricacion.dias)}` : undefined} />
          </Grupo>
        </Zona>
      </div>

      {Array.isArray(porConfirmar) && porConfirmar.length > 1 && (
        <div className="bloque panel-pc-conflictos" id="por-confirmar" role="group" aria-label="Trabajos del técnico por confirmar">
          <h2>Trabajos del técnico por confirmar</h2>
          <ul>{porConfirmar.map((id) => <li key={id}><Link className="mono" to={`/trabajos/${id}`}>{codigoTrabajo(id)}</Link></li>)}</ul>
        </div>
      )}

      {lista.length > 0 && aConflictos === '#conflictos' && (
        <div className="bloque panel-pc-conflictos" id="conflictos" role="group" aria-label="Conflictos por decidir">
          <h2>Conflictos por decidir</h2>
          <ul>
            {lista.map((c) => (
              <li key={c.plan_id ?? `trabajo-${c.trabajo_id ?? 'x'}`}>
                {c.plan_id ? <Link className="mono" to={`/planes/${c.plan_id}`}>{c.plan_id}</Link> : (
                  <>
                    <span className="suave">{TEXTO_SIN_PLAN}</span>
                    {c.trabajo_id != null && <> · <Link className="mono" to={`/trabajos/${c.trabajo_id}`}>{codigoTrabajo(c.trabajo_id)}</Link></>}
                  </>
                )}
                <span className="suave"> · {plural(c.n, 'conflicto', 'conflictos')}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="panel-pc-pie">Cada cifra abre la pantalla donde se resuelve, no un listado para mirar.</p>
    </section>
  )
}
