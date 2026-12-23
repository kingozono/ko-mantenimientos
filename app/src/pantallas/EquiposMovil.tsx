// Móvil V1.2 · 1C (diseño validado por administración el 23/12/2026; maqueta docs/propuestas/movil_v1_2/index.html#equipos):
// «Equipos» del técnico en el móvil (tercera pestaña de la barra). Lee lo mismo que la lista de siempre (`v_equipos_situacion`,
// marca de custodia BD-16 y marcas de baja) y no escribe nada: cada equipo lleva a la pantalla que ya existe para su momento
// (Recogida, Taller, Entrega, Mantenimiento en el centro). El PC y la oficina no cambian. [C-MÓVIL]
// · Buscador único: cliente, centro, modelo, número de serie, pegatina KO o T-nnnnn.
// · Cuatro cifras pulsables (no se suman). Pulsar otra cambia el filtro; pulsar la elegida lo quita; buscar quita el filtro.
// · Lista agrupada por trabajo: cliente delante, centro, T-nnnnn · tipo y plan o «Sin plan de mantenimiento».
// · El filtro y lo buscado van en la dirección (?cifra=…&buscar=…) y se guardan en la sesión del navegador: al volver a la
//   pestaña (o atrás desde otra pantalla) sigue igual.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { useCola } from '../lib/cola/ProveedorCola'
import { useActualizarEnCabecera } from '../componentes/ActualizarCabecera'
import { useEnLinea } from '../componentes/EstadoConexion'
import { AvisoMovil, CifraPulsable, CifrasPulsables, Pildora, TarjetaMovil, TituloSeccionMovil, type TonoMovil } from '../componentes/movil/PiezasMovil'
import { useCatalogoTipos } from '../lib/tiposTrabajo'
import { leerMarcasBaja, leerMotivosBaja, type MotivoBaja } from '../lib/bajaEquipos'
import { esErrorDeRed } from '../lib/cerrarTipoNuevo'
import { leerEquipos, textoDonde, type FilaEquipo, type Situacion } from '../lib/paneles'
import {
  accionEquipo, agruparPorTrabajo, cifraDe, contarCifras, filtrarMovil, type Cifra,
} from '../lib/equiposMovil'

const MAX = 300
const TONO: Record<Situacion, TonoMovil> = {
  EN_CLIENTE: 'neutra', RECOGIDO: 'aviso', EN_TALLER: 'info', PARCIAL: 'aviso', TERMINADO: 'ok', ENTREGADO: 'neutra',
}

const ICONOS: Record<Cifra | 'buscar', string[]> = {
  por_recibir: ['M3 6h11v10H3z', 'M14 9h4l3 3v4h-7', 'M7.5 18.5a1.5 1.5 0 1 0 0-.01', 'M17.5 18.5a1.5 1.5 0 1 0 0-.01'],
  por_terminar: ['M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z'],
  por_entregar: ['M21 8 12 3 3 8v8l9 5 9-5z', 'M3 8l9 5 9-5', 'M12 13v8', 'M8.5 12.5l2 2 4-4'],
  sin_identificar: ['M4 7V5a1 1 0 0 1 1-1h2', 'M17 4h2a1 1 0 0 1 1 1v2', 'M20 17v2a1 1 0 0 1-1 1h-2', 'M7 20H5a1 1 0 0 1-1-1v-2', 'M8 8v8', 'M12 8v8', 'M16 8v8'],
  buscar: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'M20 20l-4-4'],
}
function Icono({ de }: { de: Cifra | 'buscar' }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true" focusable="false">{ICONOS[de].map((d) => <path key={d} d={d} />)}</svg>
  )
}

const CIFRAS_PANTALLA: { c: Cifra; texto: string; tono: TonoMovil; titulo: string }[] = [
  { c: 'por_recibir', texto: 'Por recibir', tono: 'aviso', titulo: 'Pendientes de dar entrada en el taller' },
  { c: 'por_terminar', texto: 'Por terminar', tono: 'info', titulo: 'Pendientes de terminar en el taller' },
  { c: 'por_entregar', texto: 'Por entregar', tono: 'ok', titulo: 'Terminados en el taller, por entregar' },
  { c: 'sin_identificar', texto: 'Sin identificar', tono: 'alerta', titulo: 'Pendientes de identificar' },
]

/** Clave del filtro guardado en la sesión del navegador (por usuario: otra cuenta en el mismo móvil no lo hereda). */
const claveSesion = (usuarioId: string) => `ko.equipos-movil.${usuarioId}`

type Estado = { tipo: 'cargando' } | { tipo: 'ok'; filas: FilaEquipo[]; aviso?: string } | { tipo: 'error'; sinRed: boolean; mensaje: string }

export function EquiposMovil({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const [params, setParams] = useSearchParams()
  const cifra = cifraDe(params.get('cifra'))
  const texto = params.get('buscar') ?? ''
  const buscador = useRef<HTMLInputElement>(null)

  // Sin nada en la dirección (se ha vuelto por la pestaña de la barra): se recupera lo de esta sesión.
  const recuperado = useRef(false)
  useEffect(() => {
    const hay = !!(params.get('cifra') || params.get('buscar'))
    if (recuperado.current) {
      // Ya montada y sin filtro en la dirección (p. ej., se ha vuelto a pulsar la pestaña): se empieza de cero también en la sesión.
      if (!hay) try { sessionStorage.removeItem(claveSesion(perfil.id)) } catch { /* sin almacenamiento */ }
      return
    }
    recuperado.current = true
    if (hay) return
    try {
      const g = sessionStorage.getItem(claveSesion(perfil.id))
      if (g) setParams(new URLSearchParams(g), { replace: true })
    } catch { /* sin almacenamiento: se empieza sin filtro */ }
  }, [params, perfil.id, setParams])
  const poner = (c: Cifra | null, b: string) => {
    const n = new URLSearchParams()
    if (b) n.set('buscar', b); else if (c) n.set('cifra', c)
    try { sessionStorage.setItem(claveSesion(perfil.id), n.toString()) } catch { /* sin almacenamiento */ }
    setParams(n, { replace: true })
  }
  /** Pulsar otra cifra cambia el filtro (y quita lo buscado); pulsar la elegida lo quita. */
  const pulsarCifra = (c: Cifra) => poner(cifra === c && !texto ? null : c, '')

  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' })
  const [intento, setIntento] = useState(0)
  const enLinea = useEnLinea()
  const catalogo = useCatalogoTipos(cliente)
  const enCabecera = useActualizarEnCabecera(() => setIntento((n) => n + 1), estado.tipo === 'cargando')
  // Cuando la cola confirma un «terminado» o una entrada en el taller, se vuelve a leer (como en la lista de siempre).
  const { anotaciones } = useCola()
  const registradas = anotaciones.filter((a) => (a.operacion === 'trabajo_equipo_terminar' || a.operacion === 'trabajo_recibir') && a.estado === 'REGISTRADA').length
  const vistas = useRef(registradas)
  useEffect(() => { if (registradas !== vistas.current) { vistas.current = registradas; setIntento((i) => i + 1) } }, [registradas])

  useEffect(() => {
    let vivo = true
    leerEquipos(cliente).then((filas) => { if (vivo) setEstado({ tipo: 'ok', filas }) }).catch((e: Error) => {
      if (!vivo) return
      const m = String(e?.message ?? e)
      const sinRed = esErrorDeRed(m)
      // Si ya había una lista, se conserva y se dice que no se ha podido poner al día (no se pinta como lista vacía).
      setEstado((antes) => antes.tipo === 'ok'
        ? { tipo: 'ok', filas: antes.filas, aviso: sinRed ? 'Sin conexión: no se ha podido poner al día la lista. Es la última que se leyó.' : `No se ha podido poner al día la lista: ${m}. Es la última que se leyó.` }
        : { tipo: 'error', sinRed, mensaje: m })
    })
    return () => { vivo = false }
  }, [cliente, intento])

  const filas = estado.tipo === 'ok' ? estado.filas : []
  const cifras = useMemo(() => contarCifras(filas), [filas])
  const visibles = useMemo(() => filtrarMovil(filas, texto ? null : cifra, texto), [filas, cifra, texto])
  const grupos = useMemo(() => agruparPorTrabajo(visibles.slice(0, MAX), catalogo), [visibles, catalogo])

  // Marcas de baja de los equipos que se ven (si no se pueden leer, se dice; la lista sale igual).
  const ids = useMemo(() => visibles.slice(0, MAX).map((f) => f.equipo_id).filter((x): x is number => x != null), [visibles])
  const [bajas, setBajas] = useState<{ marcas: Map<number, { baja_motivo: string | null }>; error: string | null }>({ marcas: new Map(), error: null })
  const [motivos, setMotivos] = useState<MotivoBaja[]>([])
  const claveIds = ids.join(',')
  useEffect(() => {
    let vivo = true
    leerMarcasBaja(cliente, ids).then((m) => { if (vivo) setBajas({ marcas: m, error: null }) })
      .catch((e: Error) => { if (vivo) setBajas({ marcas: new Map(), error: e.message }) })
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cliente, claveIds, intento])
  useEffect(() => {
    let vivo = true
    leerMotivosBaja(cliente).then((m) => { if (vivo) setMotivos(m ?? []) }).catch(() => { /* sin nombres: «De baja» */ })
    return () => { vivo = false }
  }, [cliente])
  const textoBaja = (id: number | null) => {
    const m = id != null ? bajas.marcas.get(id) : undefined
    if (!m) return null
    const n = m.baja_motivo ? motivos.find((x) => x.codigo === m.baja_motivo)?.nombre : null
    return n ? `De baja · ${n}` : 'De baja'
  }

  const titulo = texto ? 'Resultados de la búsqueda' : cifra ? CIFRAS_PANTALLA.find((x) => x.c === cifra)!.titulo : 'Equipos pendientes'
  const hayFiltro = !!(texto || cifra)

  return (
    <section className="mv-equipos">
      <div className="mv-cabeza-pantalla">
        <h1>Equipos</h1>
        <p>Recepción, taller y entrega</p>
        {!enCabecera && <button type="button" className="secundario" onClick={() => setIntento((n) => n + 1)} disabled={estado.tipo === 'cargando'}>Actualizar</button>}
      </div>

      <form className="mv-buscador" role="search" onSubmit={(e) => { e.preventDefault(); buscador.current?.blur() }}>
        <Icono de="buscar" />
        <input ref={buscador} type="search" aria-label="Buscar equipos" value={texto} autoComplete="off" enterKeyHint="search"
          placeholder="Cliente, centro, modelo, serie, KO o T" onChange={(e) => poner(null, e.target.value)} />
      </form>

      {!enLinea && estado.tipo === 'ok' && (
        <AvisoMovil titulo="Sin conexión">La lista es la última que se leyó y puede no estar al día.</AvisoMovil>
      )}
      {estado.tipo === 'ok' && estado.aviso && <AvisoMovil tono="alerta">{estado.aviso}{' '}
        <button type="button" className="mv-enlace" onClick={() => setIntento((n) => n + 1)}>Reintentar</button></AvisoMovil>}

      <CifrasPulsables etiqueta="Equipos por situación (cada cifra filtra la lista)">
        {CIFRAS_PANTALLA.map((x) => (
          <CifraPulsable key={x.c} valor={estado.tipo === 'ok' ? cifras[x.c] : '—'} texto={x.texto} tono={x.tono} icono={<Icono de={x.c} />}
            elegida={!texto && cifra === x.c} alPulsar={() => pulsarCifra(x.c)} />
        ))}
      </CifrasPulsables>
      <p className="mv-leyenda">Cifras por unidad · no se suman: «Sin identificar» puede estar también en las otras.</p>

      <div className="mv-botones-dos">
        <button type="button" className="mv-boton secundario" onClick={() => { poner(null, ''); buscador.current?.focus() }}>
          <Icono de="buscar" />Buscar e historial
        </button>
      </div>

      {bajas.error && estado.tipo === 'ok' && (
        <AvisoMovil tono="alerta">No se ha podido comprobar qué equipos están de baja: {bajas.error}.{' '}
          <button type="button" className="mv-enlace" onClick={() => setIntento((n) => n + 1)}>Reintentar</button></AvisoMovil>
      )}

      {estado.tipo === 'cargando' && <p className="suave">Cargando los equipos…</p>}
      {estado.tipo === 'error' && (
        <AvisoMovil tono="alerta" titulo={estado.sinRed ? 'Sin conexión' : 'No se han podido leer los equipos'}>
          {estado.sinRed ? 'Sin conexión no se pueden leer los equipos.' : estado.mensaje}{' '}
          <button type="button" className="mv-enlace" onClick={() => setIntento((n) => n + 1)}>Reintentar</button>
        </AvisoMovil>
      )}

      {estado.tipo === 'ok' && (
        <>
          <TituloSeccionMovil derecha={hayFiltro ? <button type="button" className="mv-enlace" onClick={() => poner(null, '')}>Ver todos</button> : undefined}>
            {titulo}
          </TituloSeccionMovil>
          <p className="mv-leyenda" aria-live="polite">
            {unidades(visibles)} · {grupos.length === 1 ? '1 trabajo' : `${grupos.length} trabajos`} · agrupados por trabajo
            {visibles.length > MAX ? ` (se muestran ${MAX}: afina la búsqueda)` : ''}
          </p>
          {grupos.length === 0 ? (
            <TarjetaMovil><p className="mv-vacio">{filas.length === 0 ? 'No hay equipos que puedas ver.'
              : texto ? 'Ningún equipo coincide con la búsqueda.' : cifra ? 'No hay equipos en esta cifra.' : 'No tienes equipos pendientes. Busca para ver el historial.'}</p></TarjetaMovil>
          ) : grupos.map((g) => (
            <TarjetaMovil key={g.clave} className="mv-grupo" etiqueta={g.trabajo ? `${g.titulo} · ${g.trabajo}` : g.titulo}>
              <header className="mv-grupo-cabeza">
                <div className="mv-grupo-texto">
                  <h2>{g.titulo}</h2>
                  {(g.centros.length > 0 || g.trabajo) && <p>{[g.centros.length > 2 ? `${g.centros.length} centros` : g.centros.join(' · '), g.trabajo].filter(Boolean).join(' · ')}</p>}
                  {g.plan ? <p className={g.trabajoId != null && !g.filas.some((f) => f.plan_id) ? 'mv-sin-plan' : 'mono'}>{g.plan}</p>
                    : g.trabajoId == null && <p>{g.filas[0].trabajo_visible ? 'Sin trabajo abierto' : 'Trabajo no visible para tu perfil'}</p>}
                </div>
                <Pildora tono="info">{g.unidades === 1 ? '1 equipo' : `${g.unidades} equipos`}</Pildora>
              </header>
              <ul className="mv-equipos-lista">
                {g.filas.map((f) => (
                  <FilaEquipoMovil key={f.equipo_id != null ? `e${f.equipo_id}:${f.trabajo_id ?? ''}` : `f${f.fila_id}`} f={f} cifra={texto ? null : cifra}
                    baja={textoBaja(f.equipo_id)} centro={g.centros.length > 1 ? f.centro : null} />
                ))}
              </ul>
            </TarjetaMovil>
          ))}
          <p className="mv-pie"><Link to="/equipos?vista=tablero">Ver como tablero</Link></p>
        </>
      )}
    </section>
  )
}

const unidades = (fs: FilaEquipo[]) => { const n = fs.reduce((s, f) => s + f.cantidad, 0); return n === 1 ? '1 equipo' : `${n} equipos` }

function FilaEquipoMovil({ f, cifra, baja, centro }: { f: FilaEquipo; cifra: Cifra | null; baja: string | null; centro: string | null }) {
  const accion = accionEquipo(f, cifra)
  const identificado = f.equipo_id != null
  const nombre: ReactNode = identificado ? (f.modelo ?? 'Equipo')
    : `${f.cantidad} ${f.cantidad === 1 ? 'equipo sin identificar' : 'equipos sin identificar'}`
  return (
    <li className="mv-equipo">
      <div className="mv-equipo-datos">
        <strong>{identificado ? <Link to={`/equipos/${f.equipo_id}`} aria-label={`Ver ficha de ${f.modelo ?? 'equipo'}${f.numero_serie ? ` nº ${f.numero_serie}` : ''}`}>{nombre}</Link> : nombre}</strong>
        <small>{identificado ? (f.numero_serie ? `Nº ${f.numero_serie}` : 'Sin número de serie') : 'Pendiente de identificar'}{centro ? ` · ${centro}` : ''}</small>
        <span className="mv-equipo-pildoras">
          <Pildora tono={f.trabajo_visible ? TONO[f.situacion] : 'neutra'}>{textoDonde(f)}</Pildora>
          {baja && <Pildora tono="aviso">{baja}</Pildora>}
        </span>
      </div>
      {accion && <Link className="mv-boton mv-boton-fila" to={accion.a}>{accion.texto}</Link>}
    </li>
  )
}
