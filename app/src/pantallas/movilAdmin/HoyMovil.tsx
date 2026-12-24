// «Hoy»: la entrada de administración en el móvil (encargo del 23/12/2026). En orden: lo que espera una decisión suya, la ruta de hoy de
// cada técnico y lo que se escapa. Son las lecturas del Panel del PC (lib/panelPc, lib/paneles) y las de su pantalla de destino: aquí
// no hay reglas propias. Lo que está a cero no sale; lo que no se ha podido leer se dice, nunca como un cero. Sin datos.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useActualizarEnCabecera } from '../../componentes/ActualizarCabecera'
import { CabeceraMovil, FalloLectura, FilaCifra, Flecha } from '../../componentes/movilAdmin/Piezas'
import { AvanceMovil } from '../../componentes/movil/PiezasMovil'
import { IconoMenu, type IconoDeMenu } from '../../componentes/ui/IconoMenu'
import { rutaBorrador } from '../../componentes/borradores/AlBorrador'
import { leerBorradores, plural } from '../../lib/borradorPlanes'
import { leerPropuestas } from '../../lib/datosMaestros'
import { hoyEnEspana } from '../../lib/fechas'
import { useLeer } from '../../lib/lectura'
import {
  DIAS_PRESUPUESTO, DIAS_QUIETO, TIPO_FABRICACION, fechaLarga, leerPresupuestos, leerRecogidos, leerSalidas, leerSinEntrega, leerTrabajos,
} from '../../lib/panelPc'
import { leerConflictos, leerPanel } from '../../lib/paneles'
import { cargarSeguimiento, textoPosicion, textoProgreso, type GrupoSeg } from '../../lib/seguimientoRuta'
import { useSesion } from '../../lib/sesion'
import { codigoTrabajo } from '../../lib/trabajoCodigo'
import { TEXTO_SIN_PLAN } from '../../lib/vencimientos'

const ACCIONES: { a: string; texto: string; icono: IconoDeMenu }[] = [
  { a: '/avisos?nuevo=1', texto: 'Nuevo aviso', icono: 'campana' },
  { a: '/llamadas', texto: 'Avisar visitas', icono: 'telefono' },
  { a: '/salidas/nueva', texto: 'Preparar salida', icono: 'furgoneta' },
]

const horaMadrid = (d: Date) => Number(new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: 'numeric', hourCycle: 'h23' }).format(d))
export function saludo(ahora: Date = new Date()): string {
  const h = horaMadrid(ahora)
  return h >= 6 && h < 14 ? 'Buenos días' : h >= 14 && h < 21 ? 'Buenas tardes' : 'Buenas noches'
}
const dias = (n: number) => plural(n, 'día', 'días')

export function HoyMovil({ cliente }: { cliente: SupabaseClient }) {
  const { estado } = useSesion()
  const perfil = estado.tipo === 'dentro' ? estado.perfil : null
  const hoy = hoyEnEspana()
  const [vez, setVez] = useState(0)
  const clave = `${perfil?.id ?? ''}|${hoy}`
  const borradores = useLeer(() => leerBorradores(cliente), clave, vez)
  const trabajos = useLeer(() => leerTrabajos(cliente, hoy), clave, vez)
  const sinEntrega = useLeer(() => leerSinEntrega(cliente), clave, vez)
  const conflictos = useLeer(() => leerConflictos(cliente), clave, vez)
  const correcciones = useLeer(() => leerPropuestas(cliente), clave, vez)
  const presupuestos = useLeer(() => leerPresupuestos(cliente, hoy), clave, vez)
  const panel = useLeer(() => leerPanel(cliente), clave, vez)
  const rutas = useLeer(() => cargarSeguimiento(cliente, hoy), clave, vez)
  const salidas = useLeer(() => leerSalidas(cliente, hoy), clave, vez)
  const recogidos = useLeer(() => leerRecogidos(cliente, hoy), clave, vez)
  const leer = () => setVez((n) => n + 1)
  const todas = [borradores, trabajos, sinEntrega, conflictos, correcciones, presupuestos, panel, rutas, salidas, recogidos]
  const leyendo = todas.some((l) => l.leyendo)
  const enCabecera = useActualizarEnCabecera(leer, leyendo)
  const nombre = (perfil?.nombre ?? '').split(' ')[0]

  // ---------- Me toca decidir
  const porAutorizar = (borradores.datos ?? []).filter((b) => b.estado === 'BORRADOR' && b.planes > 0)
  const nConflictos = (conflictos.datos ?? []).reduce((n, c) => n + c.n, 0)
  const unPlan = conflictos.datos?.length === 1 ? conflictos.datos[0].plan_id : null
  const t = trabajos.datos, s = sinEntrega.datos, p = panel.datos
  const ficheros = Number(p?.ficheros_sin_importar ?? 0), afectados = Number(p?.pedidos_afectados ?? 0)
  const decidir = [
    porAutorizar.length > 0 && (
      <FilaCifra key="borradores" n={porAutorizar.length} a={rutaBorrador(porAutorizar.length === 1 ? porAutorizar[0].id : undefined)}
        texto={porAutorizar.length === 1 ? 'Cambio de fechas por autorizar' : 'Cambios de fechas por autorizar'}
        sub={porAutorizar.length === 1 ? `${porAutorizar[0].nombre} · ${plural(porAutorizar[0].planes, 'plan', 'planes')}` : `${plural(porAutorizar.reduce((n, b) => n + b.planes, 0), 'plan', 'planes')} en total`} />),
    !!t?.sinTecnico.n && <FilaCifra key="tecnico" n={t.sinTecnico.n} a="/trabajos?situacion=sin_tecnico" texto="Trabajos sin técnico"
      sub={t.sinTecnico.dias ? `El más antiguo, de hace ${dias(t.sinTecnico.dias)}` : 'El más antiguo, de hoy'} />,
    !!s?.trabajos && <FilaCifra key="entrega" n={s.trabajos} a="/trabajos/sin-entrega" texto="Terminados sin entrega asignada"
      sub={`${plural(s.equipos, 'equipo listo', 'equipos listos')} en el taller`} />,
    nConflictos > 0 && (unPlan
      ? <FilaCifra key="conflictos" n={nConflictos} a={`/planes/${unPlan}`} texto="Conflictos por decidir" sub={`En la ficha del plan ${unPlan}`} />
      : (
        <li key="conflictos">
          <details className="ma-detalle">
            <summary className="ma-fila"><span className="ma-cifra">{nConflictos}</span>
              <span className="ma-fila-texto"><strong>Conflictos por decidir</strong><span>Toca para ver dónde</span></span><Flecha /></summary>
            <ul>
              {conflictos.datos!.map((c) => (
                <li key={c.plan_id ?? `t${c.trabajo_id}`}>
                  {c.plan_id ? <Link to={`/planes/${c.plan_id}`}>Plan {c.plan_id}</Link>
                    : c.trabajo_id != null ? <Link to={`/trabajos/${c.trabajo_id}`}>{codigoTrabajo(c.trabajo_id)} · {TEXTO_SIN_PLAN}</Link> : <span>{TEXTO_SIN_PLAN}</span>}
                  <span className="suave">{c.n}</span>
                </li>
              ))}
            </ul>
          </details>
        </li>
      )),
    !!correcciones.datos?.length && <FilaCifra key="correcciones" n={correcciones.datos.length} a="/datos/correcciones" texto="Correcciones de datos" sub="Direcciones y teléfonos que han propuesto" />,
    !!presupuestos.datos?.n && <FilaCifra key="presupuestos" n={presupuestos.datos.n} a="/avisos?tipo=PRESUPUESTO" texto="Presupuestos sin respuesta" sub={`Enviados hace más de ${DIAS_PRESUPUESTO} días`} />,
    ficheros > 0 && <FilaCifra key="ficheros" n={ficheros} a="/pedidos" texto="Ficheros de pedidos sin importar" sub="Descargar e importar en el ERP" />,
    afectados > 0 && <FilaCifra key="afectados" n={afectados} a="/pedidos" texto="Pedidos afectados por cambios" />,
  ].filter(Boolean)
  const deDecidir = [borradores, trabajos, sinEntrega, conflictos, correcciones, presupuestos, panel]

  // ---------- Hoy
  const grupos = (rutas.datos?.grupos ?? []).filter((g) => g.total > 0)
  const m = salidas.datos
  const avisos = Number(p?.avisos_abiertos ?? 0)
  const deHoy = [
    !!m?.porConfirmar && <FilaCifra key="confirmar" n={m.porConfirmar} a="/llamadas" texto="Visitas de mañana por confirmar" sub={m.sinRespuesta > 0 ? `${m.sinRespuesta} sin respuesta` : undefined} />,
    avisos > 0 && <FilaCifra key="avisos" n={avisos} a="/avisos" texto="Avisos abiertos" sub="Llamadas de clientes sin cerrar" />,
  ].filter(Boolean)

  // ---------- Se escapa
  const escapa = [
    !!recogidos.datos?.n && <FilaCifra key="recogidos" n={recogidos.datos.n} a="/trabajos?situacion=camino" texto="Equipos recogidos sin entrar al taller"
      sub={recogidos.datos.dias != null ? `El que más, ${dias(recogidos.datos.dias)}` : undefined} />,
    !!t?.quietos.n && <FilaCifra key="quietos" n={t.quietos.n} a="/trabajos?situacion=antiguos" texto={`Trabajos abiertos hace más de ${DIAS_QUIETO} días`}
      sub={t.quietos.dias != null ? `El mayor, ${dias(t.quietos.dias)}` : undefined} />,
    !!t?.fabricacion.n && <FilaCifra key="fabricacion" n={t.fabricacion.n} a={TIPO_FABRICACION ? `/trabajos?tipo=${encodeURIComponent(TIPO_FABRICACION)}` : '/trabajos'}
      texto={`Fabricación abierta hace más de ${DIAS_QUIETO} días`} sub={t.fabricacion.dias != null ? `La mayor, ${dias(t.fabricacion.dias)}` : undefined} />,
    !!p?.vencidos && <FilaCifra key="vencidos" n={Number(p.vencidos)} a="/vencimientos?estado=VENCIDO" texto="Planes vencidos" sub={`${p.proximos} más vencen en 45 días`} />,
  ].filter(Boolean)

  const fallos = ([
    ['los borradores de fechas', borradores], ['los trabajos', trabajos], ['los terminados sin entrega', sinEntrega], ['los conflictos', conflictos],
    ['las correcciones', correcciones], ['los presupuestos', presupuestos], ['las cifras del panel', panel], ['las rutas de hoy', rutas],
    ['las visitas de mañana', salidas], ['los equipos recogidos', recogidos],
  ] as [string, { datos: unknown; error: string | null }][]).filter(([, l]) => l.error !== null)

  return (
    <div className="ma fv">
      <CabeceraMovil arriba={fechaLarga(hoy)} titulo={nombre ? `${saludo()}, ${nombre}` : saludo()}>
        <nav className="ma-acciones" aria-label="Acciones rápidas">
          {ACCIONES.map((x) => <Link key={x.a} to={x.a}><IconoMenu nombre={x.icono} />{x.texto}</Link>)}
        </nav>
      </CabeceraMovil>
      {!enCabecera && <button type="button" className="secundario" onClick={leer} disabled={leyendo}>Actualizar</button>}
      {fallos.length > 0 && (
        <FalloLectura que={`han podido leer ${fallos.length > 3 ? 'algunas cifras' : fallos.map((f) => f[0]).join(', ')}`} error={fallos[0][1].error!}
          conAnterior={fallos.every((f) => f[1].datos !== null)} alReintentar={leer} />
      )}

      <Zona titulo="Me toca decidir" clase="ma-decidir">
        {decidir.length > 0 && <ul className="ma-lista">{decidir}</ul>}
        <Pie vacio={decidir.length === 0} lecturas={deDecidir} texto="Nada espera por ti ahora mismo." />
      </Zona>

      <Zona titulo="Rutas de hoy" enlace={grupos.length > 0 ? { a: '/ruta', texto: 'Ver paradas' } : undefined}>
        {grupos.length > 0 && <ul className="ma-lista">{grupos.map((g) => <RutaHoy key={g.clave} g={g} tecnico={g.tecnicoId ? rutas.datos!.tecnicos[g.tecnicoId] ?? 'Técnico' : 'Sin técnico'} />)}</ul>}
        <Pie vacio={grupos.length === 0} lecturas={[rutas]} texto="Hoy no hay ninguna salida." />
        {deHoy.length > 0 && <ul className="ma-lista ma-sigue">{deHoy}</ul>}
      </Zona>

      {(escapa.length > 0 || [trabajos, recogidos, panel].some((l) => l.datos === null)) && (
        <Zona titulo="Se escapa">
          {escapa.length > 0 && <ul className="ma-lista">{escapa}</ul>}
          <Pie vacio={escapa.length === 0} lecturas={[trabajos, recogidos, panel]} texto="" />
        </Zona>
      )}
    </div>
  )
}

function Zona({ titulo, clase = '', enlace, children }: { titulo: string; clase?: string; enlace?: { a: string; texto: string }; children: React.ReactNode }) {
  return (
    <section className={`ma-zona ${clase}`.trim()} aria-label={titulo}>
      <div className="ma-zona-cab"><h2>{titulo}</h2>{enlace && <Link to={enlace.a}>{enlace.texto}</Link>}</div>
      {children}
    </section>
  )
}

/** Sin nada que enseñar: «leyendo», nada que decir (el fallo ya se ha dicho arriba) o el texto de «todo en orden». */
function Pie({ vacio, lecturas, texto }: { vacio: boolean; lecturas: { datos: unknown; error: string | null; leyendo: boolean }[]; texto: string }) {
  if (lecturas.some((l) => l.datos === null && l.leyendo && !l.error)) return <p className="ma-pie">Leyendo…</p>
  if (!vacio) return null
  if (lecturas.some((l) => l.error)) return <p className="ma-pie">No se sabe: falta algo por leer.</p>
  return texto ? <p className="ma-pie">{texto}</p> : null
}

function RutaHoy({ g, tecnico }: { g: GrupoSeg; tecnico: string }) {
  const siguiente = g.visitas.find((v) => !v.hecha)
  return (
    <li>
      <Link className="ma-ruta" to={`/ruta#${encodeURIComponent(g.clave)}`} aria-label={`Ruta de ${tecnico}: ${textoProgreso(g.hechas, g.total)}`}>
        <span className="ma-ruta-cab"><strong>{tecnico}</strong><span className="ma-ruta-cifra">{g.hechas} de {g.total}</span></span>
        <AvanceMovil hechos={g.hechas} total={g.total} texto={textoPosicion(g.posicion)} />
        {siguiente && <span className="ma-ruta-sig"><span>Siguiente</span> <strong>{siguiente.etiqueta || `Plan ${siguiente.planId}`}</strong>{siguiente.cita && ` · ${siguiente.cita}`}</span>}
      </Link>
    </li>
  )
}
