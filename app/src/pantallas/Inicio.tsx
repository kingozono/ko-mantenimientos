// Panel de oficina (#49): las cifras clave de `v_panel_oficina` (una fila; la base de datos las calcula
// y respetan lo que cada perfil puede ver). Cada cifra lleva a la pantalla donde se ve su detalle.
import { ListosParaEntregar } from '../componentes/ListosParaEntregar'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { usePc } from '../lib/pantalla'
import { leerConflictos, leerPanel, POR_ENTREGAR, type Panel, type ConflictoPanel } from '../lib/paneles'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { POR_RESOLVER, TEXTO_SIN_PLAN, consultaIndicador } from '../lib/vencimientos'
import { RUTAS } from '../rutas/registro'
import { useSesion } from '../lib/sesion'
import { puedeVerSeguimiento } from '../lib/seguimientoAcceso'
import { cargarSeguimiento, textoPosicion, textoProgreso, type SeguimientoLeido } from '../lib/seguimientoRuta'

type Cifra = { clave: keyof Panel; texto: string; a: string | null; ayuda?: string }

const venc = (q: string) => `/vencimientos?${q}`
const equipos = (q = '') => `/equipos${q ? `?${q}` : ''}`

/**
 * Grupos del panel. `a`: adónde lleva (null: sin pantalla propia, el detalle está en el mismo panel).
 * `filas`: cada fila de cifras; entre filas, una línea fina (trabajos arriba, equipos debajo).
 */
function grupos(): { titulo: string; filas: Cifra[][] }[] {
  // Pantallas que pueden no estar aún (se enlazan solo si existen en este despliegue).
  const hay = (ruta: string) => RUTAS.some((r) => r.ruta === ruta)
  return [
    { titulo: 'Vencimientos', filas: [[
      { clave: 'p1', texto: 'Prioridad P1', a: venc(consultaIndicador('p1')) },
      { clave: 'p2', texto: 'Prioridad P2', a: venc('prioridad=P2') },
      { clave: 'p3', texto: 'Prioridad P3', a: venc('prioridad=P3') },
      { clave: 'p4', texto: 'Prioridad P4', a: venc('prioridad=P4') },
      { clave: 'vencidos', texto: 'Vencidos', a: venc(consultaIndicador('vencidos')) },
      { clave: 'proximos', texto: 'Próximos (45 días)', a: venc(`estado=${encodeURIComponent('PRÓXIMO')}`) },
      { clave: 'por_resolver', texto: 'Por resolver', a: venc(`estado=${POR_RESOLVER}`),
        ayuda: 'Pendiente de resultado, reprogramar o completar' },
      { clave: 'falta_fecha', texto: 'Falta fecha', a: venc(`estado=${encodeURIComponent('FALTA FECHA')}`) },
      { clave: 'reclaman', texto: 'Reclaman', a: venc(consultaIndicador('reclaman')) },
    ]] },
    { titulo: 'Trabajos y equipos', filas: [[
      // Los trabajos, a su lista (de `trabajos`): la vista de equipos no trae los que no tienen equipos.
      { clave: 'trabajos_abiertos', texto: 'Trabajos abiertos', a: '/trabajos' },
      { clave: 'mantenimientos_abiertos', texto: 'Mantenimientos abiertos', a: '/trabajos?tipo=MANTENIMIENTO' },
      { clave: 'reparaciones_abiertas', texto: 'Reparaciones abiertas', a: '/trabajos?tipo=REPARACION' },
      { clave: 'trabajos_sin_tecnico', texto: 'Trabajos sin técnico', a: '/trabajos?sin_tecnico=1' },
    ], [
      { clave: 'equipos_recogidos', texto: 'Equipos recogidos', a: equipos('situacion=RECOGIDO') },
      { clave: 'equipos_en_taller', texto: 'Equipos en el taller', a: equipos('situacion=EN_TALLER') },
      { clave: 'equipos_parciales', texto: 'Equipos a medias', a: equipos('situacion=PARCIAL') },
      { clave: 'equipos_por_entregar', texto: 'Equipos por entregar', a: equipos(`situacion=${POR_ENTREGAR}`) },
    ]] },
    { titulo: 'Oficina', filas: [[
      { clave: 'avisos_abiertos', texto: 'Avisos abiertos', a: hay('avisos') ? '/avisos' : null },
      { clave: 'ficheros_sin_importar', texto: 'Ficheros de pedidos sin importar', a: hay('pedidos') ? '/pedidos' : null },
      { clave: 'pedidos_afectados', texto: 'Pedidos afectados por cambios', a: hay('pedidos') ? '/pedidos' : null },
      { clave: 'conflictos_abiertos', texto: 'Conflictos por decidir', a: '#conflictos' },
      { clave: 'centros_revisar', texto: 'Centros por revisar', a: hay('centros-revisar') ? '/centros-revisar' : null },
    ]] },
  ]
}

export function Inicio({ cliente }: { cliente: SupabaseClient }) {
  const pc = usePc()   // #374: «Localizar equipo» es del PC; en el móvil, el panel de siempre
  const { estado: sesion } = useSesion()
  const verRutas = pc && sesion.tipo === 'dentro' && puedeVerSeguimiento(sesion.perfil.rol)
  const [panel, setPanel] = useState<{ datos: Panel | null; conflictos: ConflictoPanel[] } | { error: string } | null>(null)
  const leer = useCallback(() => {
    let vivo = true
    Promise.all([leerPanel(cliente), leerConflictos(cliente)])
      .then(([datos, conflictos]) => { if (vivo) setPanel({ datos, conflictos }) })
      .catch((e: Error) => { if (vivo) setPanel({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente])
  useEffect(() => leer(), [leer])

  return (
    <section className="panel-oficina">
      <div className="titulo-con-accion">
        <TituloSeccion etiqueta="Panel de oficina" titulo="Mantenimientos" sub="Las cifras clave de hoy. Pulsa una para ver el detalle." />
        <span className="acciones-titulo">
          <Link className="boton" to="/trabajos/nuevo">Nuevo trabajo</Link>
          {' '}<button className="secundario" onClick={() => { setPanel(null); leer() }}>Actualizar</button>
        </span>
      </div>
      {pc && <LocalizarEquipo />}
      {verRutas && <RutasDeHoy cliente={cliente} />}
      <ListosParaEntregar cliente={cliente} oficina />
      {panel === null ? <p className="suave">Cargando las cifras…</p>
        : 'error' in panel ? <p className="error" role="alert">No se han podido leer las cifras: {panel.error}</p>
        : (
          <>
            {grupos().map((g) => (
              <div key={g.titulo} className="bloque grupo-panel" role="group" aria-label={g.titulo}>
                <h2>{g.titulo}</h2>
                {g.filas.map((fila, i) => (
                  <ul key={i} className={i > 0 ? 'cifras-panel fila-siguiente' : 'cifras-panel'}>
                  {fila.map((c) => {
                    const n = Number(panel.datos?.[c.clave] ?? 0)
                    const contenido = <><span className="cifra-valor">{n}</span><span className="cifra-texto">{c.texto}</span>
                      {c.ayuda && <span className="cifra-ayuda">{c.ayuda}</span>}</>
                    return (
                      <li key={c.clave} className={`cifra-${c.clave}${n === 0 ? ' cero' : ''}`}>
                        {c.a === null ? <div className="cifra-panel">{contenido}</div>
                          : c.a.startsWith('#') ? <a className="cifra-panel" href={c.a}>{contenido}</a>
                          : <Link className="cifra-panel" to={c.a}>{contenido}</Link>}
                      </li>
                    )
                  })}
                  </ul>
                ))}
              </div>
            ))}
            <div className="bloque grupo-panel" id="conflictos">
              <h2>Conflictos por decidir</h2>
              {panel.conflictos.length === 0 ? <p className="suave">No hay conflictos por decidir.</p> : (
                <ul className="lista-conflictos">
                  {panel.conflictos.map((c) => (
                    <li key={c.plan_id ?? `trabajo-${c.trabajo_id ?? 'x'}`}>
                      {/* #403: sin plan no hay ficha de plan: se dice, y si se sabe de qué trabajo es, se enlaza a su ficha
                          de consulta (#408). Nunca a `/planes/null`. */}
                      {c.plan_id ? <Link className="mono" to={`/planes/${c.plan_id}`}>{c.plan_id}</Link> : (
                        <>
                          <span className="suave">{TEXTO_SIN_PLAN}</span>
                          {c.trabajo_id != null && <> · <Link className="mono" to={`/trabajos/${c.trabajo_id}`}>{codigoTrabajo(c.trabajo_id)}</Link></>}
                        </>
                      )}
                      <span className="suave"> · {c.n === 1 ? '1 conflicto' : `${c.n} conflictos`}{c.plan_id ? ': se decide en su ficha' : ''}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
    </section>
  )
}

/** #374 (PC B-2): localizar un equipo por su nº de serie o su pegatina del taller. Abre Equipos con esa búsqueda
 *  (la misma lista de siempre: dónde está, su trabajo y su plan); aquí no se lee nada. */
function LocalizarEquipo() {
  const [texto, setTexto] = useState('')
  const ir = useNavigate()
  const buscar = (e: FormEvent) => {
    e.preventDefault()
    const t = texto.trim()
    if (t) ir(`/equipos?buscar=${encodeURIComponent(t)}`)
  }
  return (
    <form className="bloque localizar-equipo" role="search" aria-label="Localizar equipo" onSubmit={buscar}>
      <div>
        <h2>Localizar equipo</h2>
        <p className="suave pequeno">Dónde está y en qué trabajo, por su número de serie o su pegatina del taller (KO-00001).</p>
      </div>
      <label className="buscar">
        <span className="solo-lector">Número de serie o pegatina</span>
        <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Nº de serie o pegatina KO" />
      </label>
      <button type="submit" disabled={!texto.trim()}>Buscar</button>
    </form>
  )
}

/** Resumen «Rutas de hoy» (PC; quién lo ve: lib/seguimientoAcceso.ts). Lleva a la pestaña «Seguimiento de hoy». [C-PC] */
function RutasDeHoy({ cliente }: { cliente: SupabaseClient }) {
  const [datos, setDatos] = useState<SeguimientoLeido | { error: string } | null>(null)
  useEffect(() => {
    let vivo = true
    cargarSeguimiento(cliente).then((d) => { if (vivo) setDatos(d) }).catch((e: Error) => { if (vivo) setDatos({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente])
  const enlace = <Link to="/ruta?vista=seguimiento">Ver el seguimiento de hoy</Link>
  return (
    <div className="bloque grupo-panel rutas-hoy" role="group" aria-label="Rutas de hoy">
      <h2>Rutas de hoy</h2>
      {datos === null ? <p className="suave">Cargando las rutas…</p>
        : 'error' in datos ? <p className="error" role="alert">No se han podido leer las rutas: {datos.error}</p>
        : datos.grupos.length === 0 ? <p className="suave">No hay salidas para hoy. {enlace}</p>
        : (
          <>
            <ul className="rutas-hoy-lista">
              {datos.grupos.map((g) => (
                <li key={g.clave}>
                  <span><strong>{g.tecnicoId ? (datos.tecnicos[g.tecnicoId] ?? 'Técnico') : 'Sin técnico'}</strong>
                    <span className="suave"> · {textoPosicion(g.posicion)}</span></span>
                  <span>{textoProgreso(g.hechas, g.total)}{g.avisoSinRegistros !== null && <span className="aviso-texto"> · sin registros más de 1 h</span>}</span>
                </li>
              ))}
            </ul>
            <p>{enlace}</p>
          </>
        )}
    </div>
  )
}
