import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import {
  ESTADOS_POR_RESOLVER, INDICADORES, ORDENES, PLAZOS_TARJETA, PRIORIDADES_TARJETA, tarjetaPlazo, tarjetaPrioridad, POR_RESOLVER, SIN_FILTROS, diasDeParam, SAT_SIN_DEFINIR, SIN_PRIORIDAD, SIN_ZONA, listaDeParam, ordenDeParam, cargarVencimientos, cicloDisponible, claseEstado, fechaCorta, filtrar, opciones, ordenar,
  type Fila, type Filtros,
} from '../lib/vencimientos'
import { TEXTO_SIN_CICLO, diasEntre, textoEstado } from '../lib/ciclo'
import { ESTADO_NO_OPERATIVO, leerDatosAgenda, type DatosPlanAgenda } from '../lib/agendaPlanes'
import { AgendaPlanes } from '../componentes/AgendaPlanes'
import { AvisoAnadido, useBorradores } from '../componentes/borradores/AlBorrador'
import { BorradoresFechas } from '../componentes/borradores/BorradoresFechas'
import { DialogoVarios } from '../componentes/borradores/DialogoVarios'
import { hoyEnEspana } from '../lib/fechas'
import { agruparPorLocalidad, MARGEN_LOCALIDAD } from '../lib/localidades'
import { nombreProvincia } from '../lib/provinciasEspana'
import { Insignia } from '../componentes/ui/Piezas'
import { usePc } from '../lib/pantalla'
import { leerEnMarchaConAviso, textoEnMarcha, type EnMarcha } from '../lib/enMarcha'
import { BotonPrepararPedidos } from './Pedidos'
import { SelectorMultiple } from '../componentes/ui/SelectorMultiple'
import { SIN_DEFINIR, tiposElegibles, useTiposServicio } from '../lib/tiposServicio'
import { CasillaTodo, conMayus, estadoTodas, marcarTodas, sinSeleccionarTexto, useSeleccionConRango } from '../componentes/ui/Casillas'

/** «hace 43 días», «hoy» o «en 8 días»: los días oficiales de la base, dichos con palabras. */
const textoDias = (d: number) => (d === 0 ? 'hoy' : `${d < 0 ? 'hace' : 'en'} ${Math.abs(d)} ${Math.abs(d) === 1 ? 'día' : 'días'}`)

/** Fecha de visita del plan. Ya pasada: se dice, y en ámbar si el plan sigue sin resolver o vencido. */
function FechaVisita({ fila, fecha, hoy }: { fila: Fila; fecha: string | null | undefined; hoy: string }) {
  if (fecha === undefined) return <span className="suave">—</span>
  if (fecha === null) return <span className="suave">Sin fecha</span>
  if (fecha >= hoy) return <>{fechaCorta(fecha)}<span className="ps-detalle">{textoDias(diasEntre(hoy, fecha))}</span></>
  const pendiente = fila.estado === 'VENCIDO' || ESTADOS_POR_RESOLVER.includes(fila.estado)
  return <span className={pendiente ? 'ps-visita-pasada' : undefined}>{fechaCorta(fecha)}<span className="ps-detalle">ya pasó</span></span>
}

type Carga = { tipo: 'cargando' } | { tipo: 'error'; mensaje: string } | { tipo: 'lista'; filas: Fila[] }

export function Vencimientos({ cliente, perfil }: { cliente: SupabaseClient; perfil?: Perfil }) {
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' })
  const [intento, setIntento] = useState(0)
  // #311: planes con un trabajo en marcha (qué trabajo, dónde están los equipos, salida). Ayuda: si falla, no sale.
  const [enMarcha, setEnMarcha] = useState<Map<string, EnMarcha>>(new Map())
  // Si esa lectura falla, el listado sale igual, pero se dice (una lectura que falla se ve).
  const [errorEnMarcha, setErrorEnMarcha] = useState<string | null>(null)
  // Tras mover una visita se vuelve a leer sin vaciar la pantalla; si falla, se dice y se queda lo que había.
  const [errorRefresco, setErrorRefresco] = useState<string | null>(null)
  // Planes elegidos para preparar sus pedidos (#118); se mantienen al cambiar los filtros.
  const [elegidos, setElegidos] = useState<ReadonlySet<string>>(new Set())
  // 23/12: borradores de cambios de fecha (administración y oficina; sin la migración no se ofrecen).
  const borradores = useBorradores(cliente, perfil)
  const [variosAbierto, setVariosAbierto] = useState(false)
  // Los filtros van en la dirección (?estado=…&prioridad=…): se pueden guardar y compartir.
  const [params, setParams] = useSearchParams()
  // Estado, prioridad y zona admiten varios valores: ?prioridad=P1,P2&zona=20.01,20.02
  const filtros: Filtros = {
    estado: listaDeParam(params.get('estado')),
    prioridad: listaDeParam(params.get('prioridad')),
    zona: listaDeParam(params.get('zona')),
    texto: params.get('buscar') ?? '',
    reclama: params.get('reclama') === '1',
    sat: params.get('sat') ?? '',
    dias: diasDeParam(params.get('dias')),
    cp: listaDeParam(params.get('cp')),
  }
  // El orden va también en la dirección (?orden=vencimiento|zona); sin él, por prioridad (#159).
  const orden = ordenDeParam(params.get('orden'))
  // #337 · Agenda Planes: vista (Lista | Meses | Trimestres), año y periodo desplegado, en la dirección.
  const hoy = hoyEnEspana()
  const anioActual = Number(hoy.slice(0, 4))
  const vista: 'lista' | 'meses' | 'trimestres' = params.get('vista') === 'meses' ? 'meses' : params.get('vista') === 'trimestres' ? 'trimestres' : 'lista'
  const anioParam = Number(params.get('anio'))
  const anio = Number.isInteger(anioParam) && anioParam >= 2000 && anioParam <= 2100 ? anioParam : anioActual
  const periodoParam = params.get('periodo')
  const periodo = periodoParam != null && /^\d{1,2}$/.test(periodoParam) ? Number(periodoParam) : null
  const ponerVarios = (cambios: Record<string, string>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(cambios)) { if (v) p.set(k, v); else p.delete(k) }
    setParams(p, { replace: true })
  }
  const aniosElegibles = [...new Set([anioActual - 1, anioActual, anioActual + 1, anioActual + 2, anio])].sort((a, b) => a - b)
  const ponerLista = (clave: string, valores: string[]) => poner(clave, valores.join(','))
  const poner = (clave: string, valor: string) => {
    const p = new URLSearchParams(params)
    if (valor) p.set(clave, valor)
    else p.delete(clave)
    setParams(p, { replace: true })
  }

  useEffect(() => {
    let vivo = true
    setCarga({ tipo: 'cargando' })
    setErrorRefresco(null)
    cargarVencimientos(cliente)
      .then((filas) => vivo && setCarga({ tipo: 'lista', filas }))
      .catch((e: Error) => vivo && setCarga({ tipo: 'error', mensaje: e.message }))
    leerEnMarchaConAviso(cliente).then((r) => { if (vivo) { setEnMarcha(r.mapa); setErrorEnMarcha(r.error) } })
    return () => { vivo = false }
  }, [cliente, intento])
  // #345: tras mover una visita, se recargan los vencimientos sin vaciar la pantalla (la agenda sigue abierta).
  const [refresco, setRefresco] = useState(0)
  useEffect(() => {
    if (refresco === 0) return
    let vivo = true
    cargarVencimientos(cliente)
      .then((filas) => { if (vivo) { setCarga({ tipo: 'lista', filas }); setErrorRefresco(null) } })
      .catch((e: Error) => { if (vivo) setErrorRefresco(e.message) })   // se queda lo que había, avisado
    return () => { vivo = false }
  }, [cliente, refresco])
  // Nº de equipos previsto de cada plan (y su fecha de visita, si la vista del ciclo no la da). Solo para la lista: la agenda lee lo
  // suyo. Si falla, la lista sale igual, con «—», y se dice.
  const [datosPlan, setDatosPlan] = useState<Map<string, DatosPlanAgenda> | null>(null)
  const [errorDatosPlan, setErrorDatosPlan] = useState<string | null>(null)
  const enLista = vista === 'lista' && params.get('vista') !== 'borradores'
  useEffect(() => {
    if (!enLista) return
    let vivo = true
    leerDatosAgenda(cliente)
      .then((d) => { if (vivo) { setDatosPlan(d); setErrorDatosPlan(null) } })
      .catch((e: Error) => { if (vivo) { setDatosPlan(null); setErrorDatosPlan(e.message) } })
    return () => { vivo = false }
  }, [cliente, intento, refresco, enLista])
  const ocultarEnMarcha = params.get('en_marcha') === 'ocultar'

  const filas = carga.tipo === 'lista' ? carga.filas : []
  // #326: el filtro «Tipo de SAT» solo si la base ya guarda la modalidad del plan (#325).
  const hayModalidad = filas.some((x) => x.modalidad_sat !== undefined)
  const tipos = useTiposServicio(cliente)
  // Los activos y los que, aun desactivados, tiene algún plan o ya están elegidos en la dirección.
  const tiposSat = useMemo(() => tiposElegibles(tipos, filtros.sat, ...new Set(filas.map((x) => x.modalidad_sat))), [tipos, filas, filtros.sat])
  const op = useMemo(() => opciones(filas), [filas])
  const visibles = useMemo(
    () => ordenar(filtrar(filas, filtros), orden).filter((x) => !ocultarEnMarcha || !enMarcha.has(x.plan_id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filas, orden, params.get('estado'), params.get('prioridad'), params.get('zona'), filtros.texto, filtros.reclama, filtros.sat, filtros.dias, params.get('cp'), ocultarEnMarcha, enMarcha],
  )
  const hayFiltros = filtros.estado.length + filtros.prioridad.length + filtros.zona.length > 0 || filtros.texto !== '' || !!filtros.reclama || !!filtros.sat || filtros.dias != null || (filtros.cp?.length ?? 0) > 0 || ocultarEnMarcha
  // Maqueta: «27 visitas de la zona Norte en 2027». Solo si hay UNA zona elegida en el filtro (con su nombre).
  const ambitoZona = useMemo(() => {
    if (filtros.zona.length !== 1) return undefined
    const z = filtros.zona[0]
    if (z === SIN_ZONA) return 'sin zona'
    const prov = op.provincias.find((p) => p.codigo === z)
    const nombre = prov ? prov.nombre : op.provincias.flatMap((p) => p.zonas).find((x) => x.codigo === z)?.nombre
    return `de la zona ${z}${nombre ? ` · ${nombre}` : ''}`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.get('zona'), op])
  // Mayús + clic marca o desmarca el rango; la cabecera marca todo lo visible (con los filtros puestos).
  // 28/12: con una zona elegida, la lista va por localidades. Lo que vence más tarde se abre aparte y no entra en «Marcar todo».
  const [abiertas, setAbiertas] = useState<ReadonlySet<string>>(new Set())
  const grupos = useMemo(() => (filtros.zona.length > 0 ? agruparPorLocalidad(visibles, filtros.texto !== '') : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visibles, params.get('zona'), filtros.texto])
  const idsVisibles = useMemo(() => (grupos ? grupos.flatMap((g) => [...g.dentro, ...(abiertas.has(g.clave) ? g.despues : [])]) : visibles).map((x) => x.plan_id),
    [grupos, abiertas, visibles])
  const seleccion = useSeleccionConRango(idsVisibles, elegidos, setElegidos)
  // Resumen de todos los planes que se ven (sin filtros): lo urgente de un vistazo. #344: cada cifra lleva a la Lista
  // con solo su filtro (los demás se quitan para que no la contradigan) y se cuenta con ese mismo filtro.
  // #355: en PC, plazo y prioridad de las dos tarjetas se eligen con un selector (sin navegar); empiezan por lo que diga
  // la dirección si es una de las opciones (así, al volver de la Lista, la tarjeta sigue igual). En el móvil, 7 días y P1.
  const pc = usePc()
  const diasUrl = params.get('dias')
  const prioridadUrl = params.get('prioridad')
  const plazoDeUrl = () => { const d = Number(diasUrl); return PLAZOS_TARJETA.some((x) => x.dias === d) ? d : 7 }
  const nivelDeUrl = () => { const i = PRIORIDADES_TARJETA.findIndex((x) => x.valores.join(',') === prioridadUrl); return i >= 0 ? i + 1 : 1 }
  const [plazo, setPlazo] = useState<number>(plazoDeUrl)
  const [nivelPrio, setNivelPrio] = useState<number>(nivelDeUrl)
  // P1 de revisión sobre 3d6ce77: si la dirección cambia (Atrás/Adelante, un enlace, quitar filtros), el selector vuelve a
  // lo que diga ella (sin parámetro: 7 días y P1). Cambiar el selector no navega, así que el ajuste local se conserva.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setPlazo(plazoDeUrl()) }, [diasUrl])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setNivelPrio(nivelDeUrl()) }, [prioridadUrl])
  const resumen = useMemo(() => INDICADORES.map((i) => {
    const t = i.clave === 'vencen7' ? tarjetaPlazo(pc ? plazo : 7) : i.clave === 'p1' ? tarjetaPrioridad(pc ? nivelPrio : 1) : i
    return { ...t, valor: filtrar(filas, { ...SIN_FILTROS, ...t.filtro }).length }
  }), [filas, pc, plazo, nivelPrio])
  const enlaceIndicador = (consulta: string) => `/vencimientos?${consulta}${orden !== 'prioridad' ? `&orden=${orden}` : ''}`
  const indicadorActivo = (consulta: string) => {
    const p = new URLSearchParams(params); p.delete('orden')
    return vista === 'lista' && p.toString() === consulta
  }

  const filaPlan = (x: Fila) => (
    <tr key={x.plan_id} className={elegidos.has(x.plan_id) ? 'elegida' : undefined}>
      <td className="elegir">
        <input type="checkbox" aria-label={`Elegir ${x.plan_id}`} checked={elegidos.has(x.plan_id)}
          title="Mayús + clic: marca o desmarca desde la última pulsada" onMouseDown={sinSeleccionarTexto}
          onChange={(e) => seleccion.pulsar(x.plan_id, e.target.checked, conMayus(e))} />
      </td>
      <td data-etiqueta="Prioridad">
        <span className="valor">
          {x.prioridad ? <span className={`prioridad p${x.prioridad.slice(1)}`}>{x.prioridad}</span> : <span className="suave">—</span>}
          {x.reclama && <span className="reclama" title="El cliente reclama">Reclama</span>}
        </span>
      </td>
      <td data-etiqueta="Estado"><span className="valor"><span className={`estado ${claseEstado(x.estado)}`}>{textoEstado(x)}</span></span></td>
      <td data-etiqueta="Plan" className="mono"><span className="valor"><Link to={`/planes/${x.plan_id}`}>{x.plan_id}</Link></span></td>
      <td data-etiqueta="Cliente y centro"><span className="valor cliente-centro">
        {/* 21/12: dos enlaces separados, a la ficha del cliente y a la del centro (el del plan sigue en su columna). */}
        {x.cliente_id != null && x.cliente
          ? <Link className="enlace-ficha" to={`/datos/clientes/${encodeURIComponent(String(x.cliente_id))}`}>{x.cliente}</Link> : x.cliente}
        {x.centro ? <><span className="solo-lector"> · </span><span className="ps-centro"><Link className="enlace-ficha" to={`/datos/centros/${encodeURIComponent(String(x.centro_id))}`}>{x.centro}</Link></span></> : null}
        {enMarcha.has(x.plan_id) && (
          <span className="en-marcha"><Insignia tono="info">Trabajo en marcha</Insignia> <span className="ps-detalle">{textoEnMarcha(enMarcha.get(x.plan_id)!)}</span></span>
        )}</span></td>
      <td data-etiqueta="Localidad y zona"><span className="valor">{x.poblacion || 'Sin localidad'}
        <span className="ps-detalle">{x.zona ? `Zona ${x.zona}${x.zonaNombre ? ` · ${x.zonaNombre}` : ''}` : 'Sin zona'}</span></span></td>
      <td data-etiqueta="Equipos" className="num"><span className="valor">{datosPlan?.get(x.plan_id)?.cantidad_prevista ?? '—'}</span></td>
      <td data-etiqueta="Vence"><span className={`valor${x.dias != null && x.dias < 0 && x.estado !== ESTADO_NO_OPERATIVO ? ' ps-vencido' : ''}`}>{fechaCorta(x.vencimiento)}
        {x.dias != null && <span className="ps-detalle">{textoDias(x.dias)}</span>}</span></td>
      <td data-etiqueta="Visita"><span className="valor">
        <FechaVisita fila={x} hoy={hoy} fecha={x.fecha_visita ?? (datosPlan ? datosPlan.get(x.plan_id)?.fecha_programada ?? null : x.fecha_visita)} /></span></td>
    </tr>
  )

  if (params.get('vista') === 'borradores') {
    if (carga.tipo === 'cargando') return <p className="suave">Cargando…</p>
    const id = Number(params.get('borrador'))
    return (
      <>
        {carga.tipo === 'error' && <p className="error" role="alert">No se han podido leer los planes: {carga.mensaje}</p>}
        <BorradoresFechas borradores={borradores} id={Number.isInteger(id) && id > 0 ? id : null} filas={filas} hoy={hoy}
          enMarcha={new Set(enMarcha.keys())} alMover={() => setRefresco((n) => n + 1)} />
      </>
    )
  }

  return (
    <section className="vencimientos agenda-pc fv ps">
      {/* La cabecera de Equipos, Trabajos y Panel: título y lema, la vista (Lista · Meses · Trimestres) y las cuatro cifras. */}
      <header className="fv-cabecera agenda-cabecera">
        <div className="fv-cabecera-arriba">
          <div>
            <p className="fv-etiqueta seccion-etiqueta">Planificar</p>
            <div className="fv-titulo"><h1>Planes SAT</h1></div>
            <p className="fv-secundaria">Cuándo vence cada plan y cuándo es su visita.{perfil?.rol === 'administracion' ? ' Mueve visitas para juntar las de la misma zona en una salida.' : ''}</p>
          </div>
          <div className="eq-acciones">
            <div className="eq-vista" role="group" aria-label="Vista">
              {([['lista', 'Lista'], ['meses', 'Meses'], ['trimestres', 'Trimestres']] as const).map(([v, t]) => (
                <button key={v} type="button" aria-pressed={vista === v} onClick={() => ponerVarios({ vista: v === 'lista' ? '' : v, periodo: '' })}>{t}</button>
              ))}
            </div>
            {borradores?.disponible && (
              <Link className="boton secundario" to="/vencimientos?vista=borradores">Borradores{borradores.abiertos.length > 0 ? ` (${borradores.abiertos.length})` : ''}</Link>
            )}
            <button className="secundario" onClick={() => { setIntento((n) => n + 1); borradores?.recargar() }} disabled={carga.tipo === 'cargando'}>
              Actualizar
            </button>
          </div>
        </div>
      {carga.tipo === 'lista' && filas.length > 0 && (
        <ul className="cifras resumen-vencimientos" aria-label="Resumen de vencimientos">
          {resumen.map((c) => (
            <li key={c.clave} className={pc && (c.clave === 'vencen7' || c.clave === 'p1') ? 'con-selector' : undefined}>
              <Link className={`cifra cifra-${c.clave}${c.valor === 0 ? ' cero' : ''}`} to={enlaceIndicador(c.consulta)}
                aria-current={indicadorActivo(c.consulta) ? 'true' : undefined} title={`Ver en la lista: ${c.texto.toLowerCase()}`}>
                <span className="cifra-texto">{c.texto}</span>
                <span className="cifra-valor">{c.valor}</span>
              </Link>
              {/* #355: el selector va fuera del enlace (no se anida un control en un enlace) y no navega. */}
              {pc && c.clave === 'vencen7' && (
                <select className="selector-tarjeta" aria-label="Plazo de «Vencen en»" value={plazo} onChange={(e) => setPlazo(Number(e.target.value))}>
                  {PLAZOS_TARJETA.map((x) => <option key={x.dias} value={x.dias}>{x.opcion}</option>)}
                </select>
              )}
              {pc && c.clave === 'p1' && (
                <select className="selector-tarjeta" aria-label="Prioridades que cuenta" value={nivelPrio} onChange={(e) => setNivelPrio(Number(e.target.value))}>
                  {PRIORIDADES_TARJETA.map((x, n) => <option key={x.opcion} value={n + 1}>{x.opcion}</option>)}
                </select>
              )}
            </li>
          ))}
        </ul>
      )}
      </header>
      <AvisoAnadido borradores={borradores} />
      <BotonPrepararPedidos planes={[...elegidos]} alLimpiar={() => setElegidos(new Set())}
        otras={borradores?.disponible ? <button type="button" onClick={() => setVariosAbierto(true)}>Cambiar fecha… ({elegidos.size})</button> : undefined} />
      {variosAbierto && borradores?.disponible && elegidos.size > 0 && (
        <DialogoVarios borradores={borradores} filas={filas.filter((f) => elegidos.has(f.plan_id))} hoy={hoy}
          alCerrar={() => setVariosAbierto(false)} alTerminar={() => { setVariosAbierto(false); setElegidos(new Set()) }} />
      )}

      <form className="filtros" role="search" onSubmit={(e) => e.preventDefault()}>
        <SelectorMultiple etiqueta="Estado" unidad="estados" valores={filtros.estado} cambiar={(v) => ponerLista('estado', v)}
          grupos={[{ opciones: [{ valor: POR_RESOLVER, texto: 'Por resolver (pendiente de resultado, reprogramar o completar)' },
            ...op.estados.map((x) => ({ valor: x, texto: x }))] }]} />
        <SelectorMultiple etiqueta="Prioridad" unidad="prioridades" textoTodos="Todas" valores={filtros.prioridad}
          cambiar={(v) => ponerLista('prioridad', v)}
          grupos={[{ opciones: [...op.prioridades.map((x) => ({ valor: x, texto: x })),
            ...(op.hayPrioridadVacia ? [{ valor: SIN_PRIORIDAD, texto: 'Sin prioridad' }] : [])] }]} />
        {/* Agrupado: la provincia entera (nivel 1) y, debajo, cada zona de nivel 2 (#110). */}
        <SelectorMultiple etiqueta="Zona" unidad="zonas" textoTodos="Todas" valores={filtros.zona} cambiar={(v) => ponerLista('zona', v)}
          grupos={[
            ...op.provincias.map((p) => ({
              opcionPrincipal: { valor: p.codigo, texto: `${p.codigo}${p.nombre ? ` · ${p.nombre}` : ''}` },
              opciones: p.zonas.map((z) => ({ valor: z.codigo, texto: `${z.codigo}${z.nombre ? ` · ${z.nombre}` : ''}` })),
            })),
            ...(op.hayZonaVacia ? [{ opciones: [{ valor: SIN_ZONA, texto: 'Sin zona' }] }] : []),
          ]} />
        {hayModalidad && (
          <label className="tipo-sat">Tipo de SAT
            <select value={filtros.sat} onChange={(e) => poner('sat', e.target.value)}>
              <option value="">Todos</option>
              {tiposSat.map((t) => <option key={t.codigo} value={t.codigo}>{t.nombre}</option>)}
              <option value={SAT_SIN_DEFINIR}>{SIN_DEFINIR}</option>
            </select>
          </label>
        )}
        <label className="buscar">Buscar
          <input type="search" placeholder="Plan, cliente, centro o población" value={filtros.texto}
                 onChange={(e) => poner('buscar', e.target.value)} />
        </label>
        <label className="ordenar">Ordenar por
          <select value={orden} onChange={(e) => poner('orden', e.target.value === 'prioridad' ? '' : e.target.value)}>
            {ORDENES.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
          </select>
        </label>
        {filtros.dias != null && (
          <p className="filtro-activo" role="status">
            Solo los que vencen de hoy a {filtros.dias} {filtros.dias === 1 ? 'día' : 'días'} (sin los vencidos).
            <button type="button" className="secundario" onClick={() => poner('dias', '')}>Quitar este filtro</button>
          </p>
        )}
        {(filtros.cp?.length ?? 0) > 0 && (
          <p className="filtro-activo" role="status">
            Solo los centros con código postal de {filtros.cp!.map(nombreProvincia).join(', ')} (desde el Mapa de Planes SAT).
            <button type="button" className="secundario" onClick={() => poner('cp', '')}>Quitar este filtro</button>
          </p>
        )}
        {hayFiltros && (
          <button type="button" className="secundario" onClick={() => {
            // Quita los filtros, pero conserva el orden y la vista de la Agenda (vista, año y periodo, #337).
            const p = new URLSearchParams()
            if (orden !== 'prioridad') p.set('orden', orden)
            for (const k of ['vista', 'anio', 'periodo']) { const v = params.get(k); if (v) p.set(k, v) }
            setParams(p, { replace: true })
          }}>
            Quitar filtros
          </button>
        )}
      </form>

      {/* #344: vista, año y las dos casillas en una sola fila si caben; si no, saltan de línea sin recortar. */}
      <div className="fila-vista">
        <div className="selector-vista">
          {vista !== 'lista' && (
            <label className="campo">Año
              <select value={anio} onChange={(e) => ponerVarios({ anio: Number(e.target.value) === anioActual ? '' : e.target.value, periodo: '' })}>
                {aniosElegibles.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>
          )}
        </div>
        {/* #326: primero «Ocultar…», a su derecha «Solo los que reclaman». */}
        <div className="filtros-casillas">
          {enMarcha.size > 0 && (
            <label className="filtro-casilla">
              <input type="checkbox" checked={ocultarEnMarcha} onChange={(e) => poner('en_marcha', e.target.checked ? 'ocultar' : '')} />
              Ocultar los que tienen trabajo en marcha ({enMarcha.size})
            </label>
          )}
          <label className="filtro-casilla">
            <input type="checkbox" checked={!!filtros.reclama} onChange={(e) => poner('reclama', e.target.checked ? '1' : '')} />
            Solo los que reclaman
          </label>
        </div>
      </div>

      {carga.tipo === 'lista' && errorEnMarcha && (
        <p className="aviso-linea" role="status">No se ha podido saber qué planes tienen un trabajo en marcha ({errorEnMarcha}). La lista sale sin ese dato.</p>
      )}
      {carga.tipo === 'lista' && enLista && errorDatosPlan && (
        <p className="aviso-linea" role="status">No se ha podido leer cuántos equipos tiene cada plan ({errorDatosPlan}). La lista sale sin ese dato.</p>
      )}
      {carga.tipo === 'lista' && !cicloDisponible(carga.filas) && (
        <p className="aviso-linea" role="status">{TEXTO_SIN_CICLO}</p>
      )}
      {carga.tipo === 'lista' && errorRefresco && (
        <p className="aviso-linea" role="status">No se han podido volver a leer los vencimientos ({errorRefresco}). Lo que ves puede no estar al día: pulsa «Actualizar».</p>
      )}
      {carga.tipo === 'cargando' && <p className="suave">Cargando…</p>}
      {carga.tipo === 'error' && (
        <p className="error" role="alert">No se han podido leer los vencimientos: {carga.mensaje}</p>
      )}
      {carga.tipo === 'lista' && vista !== 'lista' && (
        <>
          <AgendaPlanes cuentaPlanes={`${visibles.length === filas.length ? `${filas.length} planes` : `${visibles.length} de ${filas.length} planes`} en la agenda`}
            cliente={cliente} filas={visibles} anio={anio} hoy={hoy} vista={vista} periodo={periodo} ambito={ambitoZona} borradores={borradores}
            alElegir={(p) => ponerVarios({ periodo: p == null ? '' : String(p) })}
            mover={perfil?.rol === 'administracion' ? { usuarioId: perfil.id, alMover: () => setRefresco((n) => n + 1) } : undefined} />
        </>
      )}
      {carga.tipo === 'lista' && vista === 'lista' && (
        <>
          <p className="suave" aria-live="polite">
            {visibles.length === filas.length ? `${filas.length} planes` : `${visibles.length} de ${filas.length} planes`}{grupos && grupos.length > 0 && `, en ${grupos.length === 1 ? '1 localidad' : `${grupos.length} localidades`}`}
          </p>
          {visibles.length === 0 ? (
            <p>{filas.length === 0 ? 'No hay planes que puedas ver.' : 'Ningún plan cumple los filtros.'}</p>
          ) : (
            <div className="agenda-marco-tabla">
            <table className="lista agenda-lista">
              <thead>
                <tr>
                  <th className="elegir"><CasillaTodo todas={seleccion.todas} algunas={seleccion.algunas} alCambiar={seleccion.marcarVisibles} /></th><th>Prioridad</th><th>Estado</th><th>Plan</th><th>Cliente y centro</th>
                  <th>Localidad y zona</th><th className="num">Equipos</th><th>Vence</th><th>Visita</th>
                </tr>
              </thead>
              <tbody>
                {!grupos ? visibles.map(filaPlan) : grupos.map((g) => {
                  const ids = g.dentro.map((x) => x.plan_id)
                  const equipos = datosPlan ? g.dentro.reduce((n, x) => n + (datosPlan.get(x.plan_id)?.cantidad_prevista ?? 0), 0) : 0
                  const abierta = abiertas.has(g.clave)
                  return (
                    <Fragment key={g.clave}>
                      <tr className="ps-localidad">
                        <td colSpan={9}><div>
                          {ids.length > 0 && <CasillaTodo etiqueta={`Elegir los de ${g.nombre}`} {...estadoTodas(ids, elegidos)} alCambiar={(m) => setElegidos(marcarTodas(ids, elegidos, m))} />}
                          <strong>{g.nombre}</strong>
                          <span className="suave">{ids.length === 0 ? `Nada en ${MARGEN_LOCALIDAD} días` : ids.length === 1 ? '1 plan' : `${ids.length} planes`}{equipos > 0 ? ` · ${equipos === 1 ? '1 equipo' : `${equipos} equipos`}` : ''}</span>
                          {g.despues.length > 0 && (
                            <button type="button" className="secundario" aria-expanded={abierta}
                              onClick={() => setAbiertas((a) => { const n = new Set(a); if (!n.delete(g.clave)) n.add(g.clave); return n })}>
                              {abierta ? 'Ocultar' : 'Ver'} {g.despues.length === 1 ? 'el que vence' : `los ${g.despues.length} que vencen`} dentro de más de {MARGEN_LOCALIDAD} días
                            </button>
                          )}
                        </div></td>
                      </tr>
                      {g.dentro.map(filaPlan)}
                      {abierta && g.despues.map(filaPlan)}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}
