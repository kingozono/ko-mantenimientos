// Mapa de Planes SAT (encargo de administración del 22/12/2026, app de PC; oficina y administración).
// Arriba, las cifras de la cartera (clientes, centros, planes, equipos, zonas y facturación estimada) y lo cumplido
// del año. Con «Mapa», el mapa de provincias de España, coloreado por la métrica que se elija, por provincia o por
// comunidad; al pinchar una, su resumen con sus zonas de reparto y sus centros, y el enlace a Planes SAT filtrado.
// «Planificar salidas» lleva a preparar una salida (la pantalla de siempre). Solo lee: los cálculos, en lib/mapaSat.ts.
// El estado del mapa va en la dirección (?mapa=1&metrica=…&por=…&sel=…): se puede guardar y compartir.
import { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { hoyEnEspana } from '../lib/fechas'
import {
  DIAS_PROXIMOS, ESCALA, METRICAS, SIN_DATOS, calcularCartera, colorDe, entero, esMetrica, esPorcentaje, euros, leerDatosMapa, porcentajeCumplido, porcentajeServicios,
  textoMetrica, tramos, valorMetrica, type Ambito, type Cartera, type Metrica, type Resumen, textoOtros, type OtrasSituaciones,
} from '../lib/mapaSat'
import { COMUNIDADES, PROVINCIAS, nombreComunidad, nombreProvincia, provinciasDeComunidad } from '../lib/provinciasEspana'
import type { ModoMapa } from '../componentes/MapaEspana'

const MapaEspana = lazy(() => import('../componentes/MapaEspana'))

type Carga = { tipo: 'cargando' } | { tipo: 'error'; mensaje: string } | { tipo: 'lista'; cartera: Cartera }

/** Texto de la línea pequeña que explica la facturación estimada (es una propuesta). */
export const CRITERIO_FACTURACION =
  'Estimación anual sin IVA: por cada plan activo, el importe de su último albarán o pedido de los últimos 12 meses, ' +
  'multiplicado por las veces que toca al año según su periodicidad (importe × 12 / meses). Criterio aprobado por administración el 22/12/2026.'

const plural = (n: number, uno: string, varios: string) => `${entero(n)} ${n === 1 ? uno : varios}`

/** Ruta de Planes SAT con los planes de unas provincias por el código postal del centro (`?cp=`), el mismo criterio
 *  que el mapa (no la zona de reparto: un centro puede no tenerla, o tener una de otra provincia). */
export const enlacePlanes = (provincias: string[], extra = '') =>
  `/vencimientos?cp=${provincias.join(',')}${extra}`

export function MapaSat({ cliente }: { cliente: SupabaseClient }) {
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' })
  const [intento, setIntento] = useState(0)
  const [params, setParams] = useSearchParams()
  const hoy = hoyEnEspana()

  const abierto = params.get('mapa') === '1'
  const metrica: Metrica = esMetrica(params.get('metrica')) ? (params.get('metrica') as Metrica) : 'centros'
  const modo: ModoMapa = params.get('por') === 'comunidad' ? 'comunidad' : 'provincia'
  const sel = params.get('sel')
  const poner = (cambios: Record<string, string | null>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(cambios)) { if (v) p.set(k, v); else p.delete(k) }
    setParams(p, { replace: true })
  }

  useEffect(() => {
    let vivo = true
    setCarga({ tipo: 'cargando' })
    leerDatosMapa(cliente, hoy)
      .then((d) => vivo && setCarga({ tipo: 'lista', cartera: calcularCartera(d) }))
      .catch((e: Error) => vivo && setCarga({ tipo: 'error', mensaje: e.message || 'error desconocido' }))
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cliente, intento])

  return (
    <div className="mapa-sat">
      <div className="mapa-sat-cabecera">
        <TituloSeccion etiqueta="Planificar" titulo="Mapa de Planes SAT"
          sub="La cartera de planes de mantenimiento: lo que hay, lo que vale y lo que llevamos hecho este año." />
        <div className="mapa-sat-acciones">
          <button type="button" className="boton secundario" aria-expanded={abierto} aria-controls="mapa-sat-mapa"
            onClick={() => poner({ mapa: abierto ? null : '1' })}>
            {abierto ? 'Ocultar mapa' : 'Mapa'}
          </button>
          <Link className="boton mapa-sat-planificar" to="/salidas/nueva">Planificar salidas</Link>
        </div>
      </div>

      {carga.tipo === 'cargando' && <p role="status">Leyendo los planes…</p>}
      {carga.tipo === 'error' && (
        <div className="error" role="alert">
          <p>No se han podido leer los planes: {carga.mensaje}</p>
          <button type="button" className="boton secundario" onClick={() => setIntento((n) => n + 1)}>Reintentar</button>
        </div>
      )}
      {carga.tipo === 'lista' && (
        <>
          <CifrasCartera r={carga.cartera.total} sinProvincia={carga.cartera.centrosSinProvincia} />
          <Cumplido r={carga.cartera.total} anio={carga.cartera.anio} />
          {abierto && (
            <PanelMapa cartera={carga.cartera} metrica={metrica} modo={modo} sel={sel}
              onMetrica={(m) => poner({ metrica: m === 'centros' ? null : m })}
              onModo={(m) => poner({ por: m === 'provincia' ? null : m, sel: null })}
              onElegir={(c) => poner({ sel: c === sel ? null : c })} />
          )}
        </>
      )}
    </div>
  )
}

function CifrasCartera({ r, sinProvincia }: { r: Resumen; sinProvincia: number }) {
  const datos: { texto: string; valor: string; clave: string }[] = [
    { clave: 'clientes', texto: 'Clientes con plan activo', valor: entero(r.clientes) },
    { clave: 'centros', texto: 'Centros con plan activo', valor: entero(r.centros) },
    { clave: 'planes', texto: 'Planes activos', valor: entero(r.planes) },
    { clave: 'equipos', texto: 'Equipos en planes', valor: entero(r.equipos) },
    { clave: 'zonas', texto: 'Zonas de reparto', valor: entero(r.zonas) },
    { clave: 'facturacion', texto: 'Facturación estimada anual', valor: euros(r.facturacion) },
  ]
  return (
    <section className="mapa-sat-bloque" aria-labelledby="mapa-sat-cartera">
      <h2 id="mapa-sat-cartera" className="mapa-sat-h2">Cartera de planes</h2>
      <dl className="mapa-sat-cifras">
        {datos.map((d) => (
          <div key={d.clave} className={`mapa-sat-cifra${d.clave === 'facturacion' ? ' dinero' : ''}`} data-cifra={d.clave}>
            <dt>{d.texto}</dt>
            <dd>{d.valor}</dd>
          </div>
        ))}
      </dl>
      <p className="mapa-sat-nota">{CRITERIO_FACTURACION}{' '}
        <strong>{r.sinImporte === 0 ? 'Todos los planes tienen importe conocido.' : `${plural(r.sinImporte, 'plan', 'planes')} sin importe conocido (no suman).`}</strong>
      </p>
      <p className="mapa-sat-nota">
        Planes activos: los de situación ACTIVO. Equipos: los identificados en el plan o, si es mayor, la cantidad prevista.
        {sinProvincia > 0 && <> <strong>{plural(sinProvincia, 'centro', 'centros')} sin código postal válido</strong>: cuentan en el total, no en el mapa.</>}
      </p>
    </section>
  )
}

function Barra({ pct, etiqueta, vacio }: { pct: number | null; etiqueta: string; vacio: string }) {
  return (
    <div className="mapa-sat-barra" role="progressbar" aria-label={etiqueta} aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={pct ?? 0} aria-valuetext={pct == null ? vacio : `${pct} %`}>
      <span style={{ width: `${pct ?? 0}%` }} />
    </div>
  )
}

/** Debajo de la cifra de los planes activos, en pequeño: los de otra situación, que Planes SAT también enseña al entrar. */
function Otros({ de }: { de: OtrasSituaciones }) {
  const texto = textoOtros(de)
  return texto ? <small className="mapa-sat-otros"> {texto}</small> : null
}

function Cumplido({ r, anio }: { r: Resumen; anio: number }) {
  const pct = porcentajeCumplido(r)
  const total = r.cumplidos + r.pendientesAnio
  const pctServ = porcentajeServicios(r)
  return (
    <section className="mapa-sat-bloque" aria-labelledby="mapa-sat-cumplido">
      <h2 id="mapa-sat-cumplido" className="mapa-sat-h2">Cumplido hasta hoy · {anio}</h2>
      <div className="mapa-sat-cumplido">
        <div className="mapa-sat-avance">
          <h3 className="mapa-sat-h3">Por planes</h3>
          <p className="mapa-sat-pct" data-cifra="cumplido">{pct == null ? '—' : `${pct} %`}</p>
          <p>{entero(r.cumplidos)} de {plural(total, 'plan', 'planes')} con el servicio del año hecho</p>
          <Barra pct={pct} etiqueta={`Cumplido ${anio} por planes`} vacio="sin planes que cumplir" />
          <p className="mapa-sat-nota">
            Hechos: planes activos con el último servicio en {anio} y el siguiente vencimiento ya en {anio + 1}. Pendientes: los que vencen o
            vencieron hasta el 31/12/{anio} sin hacer ({entero(r.pendientesAnio)}). Sale de los vencimientos que calcula la base de datos.
          </p>
        </div>
        <div className="mapa-sat-avance">
          <h3 className="mapa-sat-h3">Por servicios</h3>
          <p className="mapa-sat-pct" data-cifra="cumplido-servicios">{pctServ == null ? '—' : `${pctServ} %`}</p>
          <p>{entero(r.serviciosHechos)} de {plural(r.serviciosEsperados, 'servicio', 'servicios')} que tocaban en {anio}</p>
          <Barra pct={pctServ} etiqueta={`Cumplido ${anio} por servicios`} vacio="sin servicios que tocaran" />
          <p className="mapa-sat-nota">
            Tocaban: según la periodicidad de cada plan activo (anual 1, semestral 2, trimestral 4…; bienal, 1 si le tocaba este año).
            Hechos: mantenimientos realizados en {anio}, sin pasar de los que tocaban en cada plan. Los planes sin periodicidad no cuentan.
          </p>
        </div>
        <ul className="mapa-sat-alertas">
          <li><Link to="/vencimientos?estado=VENCIDO" data-cifra="vencidos"><strong>{entero(r.vencidos)}</strong> vencidos<Otros de={r.otros.vencidos} /></Link></li>
          <li><Link to={`/vencimientos?dias=${DIAS_PROXIMOS}`} data-cifra="proximos"><strong>{entero(r.proximos)}</strong> vencen en los próximos {DIAS_PROXIMOS} días<Otros de={r.otros.proximos} /></Link></li>
          <li><Link to="/vencimientos?prioridad=P1" data-cifra="p1"><strong>{entero(r.p1)}</strong> P1 pendientes<Otros de={r.otros.p1} /></Link></li>
        </ul>
      </div>
    </section>
  )
}

function PanelMapa({ cartera, metrica, modo, sel, onMetrica, onModo, onElegir }: {
  cartera: Cartera; metrica: Metrica; modo: ModoMapa; sel: string | null
  onMetrica: (m: Metrica) => void; onModo: (m: ModoMapa) => void; onElegir: (codigo: string) => void
}) {
  const ambitos = modo === 'provincia' ? cartera.porProvincia : cartera.porComunidad
  const lista = modo === 'provincia' ? PROVINCIAS : COMUNIDADES
  const nombre = modo === 'provincia' ? nombreProvincia : nombreComunidad
  const textoMetricaElegida = METRICAS.find((m) => m.valor === metrica)!.texto
  const { colores, etiquetas, escala } = useMemo(() => {
    const valores = new Map([...ambitos.entries()].map(([k, a]) => [k, valorMetrica(a.resumen, metrica)]))
    const escala = tramos([...valores.values()], metrica)
    const colores = new Map([...valores.entries()].map(([k, v]) => [k, colorDe(v, metrica, escala)]))
    const etiquetas = new Map(lista.map((x) => [x.codigo,
      `${x.nombre}: ${textoMetrica(valores.get(x.codigo) ?? (esPorcentaje(metrica) ? null : 0), metrica)} (${textoMetricaElegida.toLowerCase()})`]))
    return { colores, etiquetas, escala }
  }, [ambitos, metrica, lista, textoMetricaElegida])
  const elegido = sel ? ambitos.get(sel) : undefined
  // La tabla, por nombre (el mapa ya ordena por sitio).
  const conDatos = [...ambitos.entries()].sort(([x], [y]) => nombre(x).localeCompare(nombre(y), 'es'))

  return (
    <section id="mapa-sat-mapa" className="mapa-sat-bloque mapa-sat-panel" aria-labelledby="mapa-sat-titulo-mapa">
      <h2 id="mapa-sat-titulo-mapa" className="mapa-sat-h2">Mapa por {modo === 'provincia' ? 'provincias' : 'comunidades autónomas'}</h2>
      <div className="mapa-sat-controles">
        <label>Métrica{' '}
          <select value={metrica} onChange={(e) => onMetrica(e.target.value as Metrica)}>
            {METRICAS.map((m) => <option key={m.valor} value={m.valor}>{m.texto}</option>)}
          </select>
        </label>
        <fieldset className="mapa-sat-segmento">
          <legend>Ver por</legend>
          {(['comunidad', 'provincia'] as const).map((m) => (
            <label key={m} className={modo === m ? 'activo' : ''}>
              <input type="radio" name="mapa-sat-por" value={m} checked={modo === m} onChange={() => onModo(m)} />
              {m === 'comunidad' ? 'Comunidad autónoma' : 'Provincia'}
            </label>
          ))}
        </fieldset>
      </div>
      <div className="mapa-sat-cuerpo">
        <div className="mapa-sat-lienzo">
          <Suspense fallback={<p role="status">Cargando el mapa…</p>}>
            <MapaEspana modo={modo} colores={colores} etiquetas={etiquetas} seleccion={sel} onElegir={onElegir}
              titulo={`Mapa de España por ${modo === 'provincia' ? 'provincias' : 'comunidades autónomas'}: ${textoMetricaElegida}. Pulse una para ver su resumen.`} />
          </Suspense>
          <Leyenda metrica={metrica} escala={escala} />
        </div>
        <aside className="mapa-sat-resumen" aria-live="polite">
          {elegido && sel
            ? <ResumenAmbito ambito={elegido} nombre={nombre(sel)}
                provincias={modo === 'provincia' ? [sel] : provinciasDeComunidad(sel).filter((p) => cartera.porProvincia.has(p))} />
            : sel
              ? <p><strong>{nombre(sel)}</strong>: sin planes activos.</p>
              : <p className="mapa-sat-nota">Pulse una {modo === 'provincia' ? 'provincia' : 'comunidad'} del mapa (o de la tabla) para ver sus cifras, sus zonas de reparto y sus centros.</p>}
        </aside>
      </div>
      <table className="mapa-sat-tabla">
        <caption>Los mismos datos del mapa, en tabla ({modo === 'provincia' ? 'provincias' : 'comunidades'} con planes)</caption>
        <thead>
          <tr>
            <th scope="col">{modo === 'provincia' ? 'Provincia' : 'Comunidad'}</th>
            {METRICAS.map((m) => <th key={m.valor} scope="col">{m.texto}</th>)}
          </tr>
        </thead>
        <tbody>
          {conDatos.length === 0 && <tr><td colSpan={METRICAS.length + 1}>Ningún centro con plan activo tiene un código postal válido.</td></tr>}
          {conDatos.map(([codigo, a]) => (
            <tr key={codigo} className={sel === codigo ? 'elegida' : undefined}>
              <th scope="row">
                <button type="button" className="enlace" aria-pressed={sel === codigo} onClick={() => onElegir(codigo)}>{nombre(codigo)}</button>
              </th>
              {METRICAS.map((m) => <td key={m.valor}>{textoMetrica(valorMetrica(a.resumen, m.valor), m.valor)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function Leyenda({ metrica, escala }: { metrica: Metrica; escala: { desde: number; hasta: number }[] }) {
  const t = (v: number) => textoMetrica(metrica === 'facturacion' ? Math.round(v / 100) * 100 : Math.round(v), metrica)
  return (
    <div className="mapa-sat-leyenda" aria-label="Leyenda del mapa">
      <span className="mapa-sat-leyenda-item"><span className="muestra" style={{ background: SIN_DATOS }} aria-hidden="true" />{esPorcentaje(metrica) ? 'Sin nada que cumplir' : 'Sin datos'}</span>
      {escala.map((x, i) => (
        <span key={i} className="mapa-sat-leyenda-item">
          <span className="muestra" style={{ background: ESCALA[i] }} aria-hidden="true" />
          {i === 0 ? `hasta ${t(x.hasta)}` : `${t(x.desde)} – ${t(x.hasta)}`}
        </span>
      ))}
    </div>
  )
}

function ResumenAmbito({ ambito, nombre, provincias }: { ambito: Ambito; nombre: string; provincias: string[] }) {
  const r = ambito.resumen
  const pct = porcentajeCumplido(r)
  const pctServ = porcentajeServicios(r)
  return (
    <div className="mapa-sat-ficha">
      <h3>{nombre}</h3>
      <dl className="mapa-sat-mini">
        <div><dt>Clientes</dt><dd>{entero(r.clientes)}</dd></div>
        <div><dt>Centros</dt><dd>{entero(r.centros)}</dd></div>
        <div><dt>Planes</dt><dd>{entero(r.planes)}</dd></div>
        <div><dt>Equipos</dt><dd>{entero(r.equipos)}</dd></div>
        <div><dt>Facturación estimada</dt><dd>{euros(r.facturacion)}</dd></div>
        <div><dt>Sin importe</dt><dd>{entero(r.sinImporte)}</dd></div>
        <div><dt>Vencidos</dt><dd>{entero(r.vencidos)}<Otros de={r.otros.vencidos} /></dd></div>
        <div><dt>Cumplido (planes)</dt><dd>{pct == null ? '—' : `${pct} %`}</dd></div>
        <div><dt>Cumplido (servicios)</dt><dd>{pctServ == null ? '—' : `${pctServ} % · ${entero(r.serviciosHechos)} de ${entero(r.serviciosEsperados)}`}</dd></div>
      </dl>
      <div className="mapa-sat-ficha-acciones">
        <Link className="boton" to={enlacePlanes(provincias)}>Ver sus planes en Planes SAT</Link>
        <Link className="boton secundario" to={enlacePlanes(provincias, '&orden=zona')}>Elegir planes para una salida</Link>
      </div>
      <p className="mapa-sat-nota">Planes SAT se abre con los mismos planes (por el código postal del centro); la salida se prepara desde allí, eligiendo los planes.</p>
      <h4>Zonas de reparto ({entero(ambito.zonas.length)})</h4>
      {ambito.zonas.length === 0 && <p className="mapa-sat-nota">Ningún centro tiene zona de reparto asignada.</p>}
      <ul className="mapa-sat-zonas">
        {ambito.zonas.map((z) => (
          <li key={z.codigo}>
            <details>
              <summary><strong>{z.codigo}</strong>{z.nombre && ` · ${z.nombre}`} — {plural(z.centros.length, 'centro', 'centros')}</summary>
              <ul>
                {z.centros.map((c) => <li key={c.id}>{c.nombre}{c.cliente && <span className="mapa-sat-cliente"> · {c.cliente}</span>}</li>)}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </div>
  )
}
