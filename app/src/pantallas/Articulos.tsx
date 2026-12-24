// Configurar → Datos → Artículos (#545; rehecha el 23/12/2026 por encargo de administración): buscador arriba, filtros, en la
// lista solo lo importante y el resto al pulsar; exportar como respaldo, importar de Líder y alta a mano de lo que aún no está
// en Líder. Oficina y Administración (la ruta es solo para oficina; la base de datos lo exige igualmente). El técnico elige
// artículos en otras pantallas; aquí no entra. La búsqueda, los filtros, el orden y cómo se agrupa van en la dirección.
// 24/12/2026 (administración): casillas «Servicios» y «Productos», filtro por grupo/modelo y «Agrupar por». [C-PC]
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { leerArticulos, type Articulo } from '../lib/articulos'
import {
  SIN_FILTROS, TIPOS, agrupar, buscar, escribirVista, filtrar, hayFiltros, indexar, leerVista, opciones, ordenar, type Filtros, type Orden, type Sentido, type Tipo, type Vista,
} from '../lib/articulosLista'
import { arbolApartados, leerApartados, type Apartados } from '../lib/clasificacionArticulos'
import { CabeceraDatos } from '../componentes/datos/CabeceraDatos'
import { FichaV2, FilaFicha } from '../componentes/ficha/PiezasFicha'
import { ExportarArticulos } from '../componentes/articulos/ExportarArticulos'
import { FormArticulo } from '../componentes/articulos/FormArticulo'
import { ImportarArticulos } from '../componentes/articulos/ImportarArticulos'
import { ListaArticulos } from '../componentes/articulos/ListaArticulos'
import { BloquesArticulos } from '../componentes/articulos/BloquesArticulos'

type Modo = { tipo: 'lista' } | { tipo: 'importar' } | { tipo: 'form'; articulo: Articulo | null }
const NINGUNO: Articulo[] = []
const TEXTO_TIPO: Record<Tipo, string> = { servicio: 'Servicios', producto: 'Productos', sin: 'Sin clasificar' }
const n = (x: number) => x.toLocaleString('es-ES')

export function Articulos({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const [lectura, setLectura] = useState<Articulo[] | null | { error: string } | undefined>(undefined)
  const [apartados, setApartados] = useState<Apartados>(null)
  const [modo, setModo] = useState<Modo>({ tipo: 'lista' })
  const [aviso, setAviso] = useState<string | null>(null)
  const [vez, setVez] = useState(0)
  const [params, setParams] = useSearchParams()
  const vista = useMemo(() => leerVista(params), [params])

  useEffect(() => {
    let vivo = true
    Promise.all([leerArticulos(cliente), leerApartados(cliente)]).then(([l, x]) => { if (vivo) { setApartados(x); setLectura(l) } }).catch((e: Error) => { if (vivo) setLectura({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, vez])

  const lista = Array.isArray(lectura) ? lectura : NINGUNO
  // Lo que se escribe vive aquí y pasa a la dirección al parar: si la caja dependiera de la dirección, escribiendo deprisa con
  // miles de artículos se perderían letras.
  const [texto, setTexto] = useState(vista.q)
  const enviado = useRef(vista.q)
  // Lo último que se ha pedido, aunque la dirección aún no haya cambiado: así dos casillas pulsadas seguidas no se pisan.
  const pedida = useRef(vista)
  const cambiar = useCallback((c: Partial<Vista>) => {
    enviado.current = texto
    pedida.current = { ...pedida.current, q: texto, ...c }
    setParams(escribirVista(pedida.current), { replace: true })
  }, [texto, setParams])
  // Las casillas responden al momento, sin esperar a la dirección.
  const [tipos, setTipos] = useState(vista.filtros.tipo)
  useEffect(() => { pedida.current = vista; setTipos(vista.filtros.tipo) }, [vista])
  useEffect(() => {
    if (vista.q !== enviado.current) { enviado.current = vista.q; setTexto(vista.q); return } // atrás, adelante o un enlace
    if (texto === vista.q) return
    const t = setTimeout(() => cambiar({}), 250)
    return () => clearTimeout(t)
  }, [texto, vista.q, cambiar])
  const poner = (f: Partial<Filtros>) => cambiar({ filtros: { ...pedida.current.filtros, ...f } })

  // Escribir no espera a que se repinte la lista.
  const q = useDeferredValue(texto)
  const { filtros, por, sentido } = vista
  const clave = JSON.stringify(filtros)
  const indice = useMemo(() => indexar(lista), [lista])
  // Para exportar lo que se ve, lo mismo sobre el catálogo recién leído.
  const ver = useCallback((l: Articulo[]) => ordenar(filtrar(buscar(indexar(l), q), JSON.parse(clave) as Filtros), por, sentido, q), [q, clave, por, sentido])
  const encontrados = useMemo(() => buscar(indice, q), [indice, q])
  const visibles = useMemo(() => ordenar(filtrar(encontrados, JSON.parse(clave) as Filtros), por, sentido, q), [encontrados, clave, por, sentido, q])
  const rutas = useMemo(() => { const x = arbolApartados(apartados?.familia ?? []); return new Map(x.enOrden.map(({ f }) => [`f${f.id}`, x.ruta(f)])) }, [apartados])
  const deFamilia = useMemo(() => opciones('familia', indice, encontrados, JSON.parse(clave) as Filtros, rutas), [indice, encontrados, clave, rutas])
  const deGrupo = useMemo(() => (apartados ? opciones('grupo', indice, encontrados, JSON.parse(clave) as Filtros) : []), [indice, encontrados, clave, apartados])
  // Sin grupos en la base, agrupar por grupo no se ofrece (ni vale si viene en la dirección).
  const agrupado = vista.agrupar === 'grupo' && !apartados ? '' : vista.agrupar
  const bloques = useMemo(() => (agrupado ? agrupar(agrupado, visibles, indice, apartados?.[agrupado] ?? null) : null), [agrupado, visibles, indice, apartados])
  // «Sin clasificar» solo tiene casilla si hay alguno en el catálogo.
  const casillas = useMemo(() => TIPOS.filter((t) => t !== 'sin' || lista.some((a) => a.es_servicio == null)), [lista])
  const sinMarcar = !casillas.some((t) => filtros.tipo.includes(t))
  const cuenta = useMemo(() => {
    const hay = (f: Partial<Filtros>) => filtrar(encontrados, { ...(JSON.parse(clave) as Filtros), ...f }).length
    return { producto: hay({ tipo: ['producto'] }), servicio: hay({ tipo: ['servicio'] }), sin: hay({ tipo: ['sin'] }),
      vigentes: hay({ estado: '' }), no: hay({ estado: 'no' }), estado: hay({ estado: 'todos' }), pendientes: hay({ pendientes: true }), sinFiltros: encontrados.length }
  }, [encontrados, clave])
  const ultima = useMemo(() => lista.reduce((m, a) => ((a.importado_en ?? '') > m ? a.importado_en! : m), ''), [lista])

  const abrir = (m: Modo) => { setAviso(null); setModo(m) }
  const hecho = (texto: string) => { setAviso(texto); setModo({ tipo: 'lista' }); setVez((v) => v + 1) }
  const enLista = modo.tipo === 'lista' && lista.length > 0

  return (
    <FichaV2>
      <CabeceraDatos activa="articulos" titulo="Artículos"
        sub={`Productos y servicios de Líder.${ultima ? ` Última importación: ${new Date(ultima).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric' })}.` : ''}`}
        accion={enLista && (
          <div className="art-cabecera-acciones">
            <button type="button" onClick={() => abrir({ tipo: 'importar' })}>Importar de Líder</button>
            <button type="button" className="secundario" onClick={() => abrir({ tipo: 'form', articulo: null })}>Nuevo artículo</button>
            <ExportarArticulos cliente={cliente} total={lista.length} viendo={visibles.length} filtrar={ver} />
          </div>
        )}>
        {enLista && (
          <label className="art-buscador">
            <span className="oculto-visual">Buscar artículos</span>
            <input type="search" value={texto} placeholder={apartados ? 'Código, descripción, familia o grupo/modelo' : 'Código, descripción o familia'} autoComplete="off" spellCheck={false}
              onChange={(e) => setTexto(e.target.value)} />
          </label>
        )}
      </CabeceraDatos>
      {aviso && <FilaFicha tono="info" rol="status">{aviso}</FilaFicha>}

      {lectura === undefined ? <p className="suave">Cargando…</p>
        : lectura === null ? <FilaFicha tono="neutra" rol="status">El catálogo de artículos todavía no está activado en la base de datos. Cuando se aplique, aparecerá aquí.</FilaFicha>
        : 'error' in lectura ? (
          <FilaFicha tono="error" rol="alert" accion={<button type="button" className="secundario" onClick={() => { setLectura(undefined); setVez((v) => v + 1) }}>Reintentar</button>}>
            No se han podido leer los artículos: {lectura.error}
          </FilaFicha>
        )
        : modo.tipo === 'importar' ? <ImportarArticulos cliente={cliente} perfil={perfil} existentes={lista} apartadosHoy={apartados} alTerminar={hecho} alCancelar={() => abrir({ tipo: 'lista' })} />
        : modo.tipo === 'form' ? <FormArticulo cliente={cliente} perfil={perfil} actual={modo.articulo} existentes={lista} apartados={apartados} alTerminar={hecho} alCancelar={() => abrir({ tipo: 'lista' })} />
        : lista.length === 0 ? <Vacio alImportar={() => abrir({ tipo: 'importar' })} alCrear={() => abrir({ tipo: 'form', articulo: null })} />
        : (
          <section className="fv-tarjeta art-lista" aria-label="Lista de artículos">
            <div className="art-tipos" role="group" aria-label="Qué se ve">
              {casillas.map((t) => (
                <label key={t} className="filtro-casilla">
                  <input type="checkbox" checked={tipos.includes(t)}
                    onChange={(e) => { const l = TIPOS.filter((x) => (x === t ? e.target.checked : pedida.current.filtros.tipo.includes(x))); setTipos(l); poner({ tipo: l }) }} /> {TEXTO_TIPO[t]} ({n(cuenta[t])})
                </label>
              ))}
            </div>
            <div className="art-filtros" role="group" aria-label="Filtros">
              <label className="campo art-familia">Familia
                <select value={filtros.familia} onChange={(e) => poner({ familia: e.target.value })}>
                  <option value="">Todas</option>
                  {deFamilia.map((f) => <option key={f.clave} value={f.clave}>{f.nombre} ({n(f.cuantos)})</option>)}
                </select>
              </label>
              {apartados && (
                <label className="campo art-familia">Grupo/modelo
                  <select value={filtros.grupo} onChange={(e) => poner({ grupo: e.target.value })}>
                    <option value="">Todos</option>
                    {deGrupo.map((g) => <option key={g.clave} value={g.clave}>{g.nombre} ({n(g.cuantos)})</option>)}
                  </select>
                </label>
              )}
              <label className="campo">Estado
                <select value={filtros.estado} onChange={(e) => poner({ estado: e.target.value as Filtros['estado'] })}>
                  <option value="">Vigentes ({n(cuenta.vigentes)})</option>
                  <option value="no">No vigentes ({n(cuenta.no)})</option>
                  <option value="todos">Todos ({n(cuenta.estado)})</option>
                </select>
              </label>
              <button type="button" className="secundario art-pendientes" aria-pressed={filtros.pendientes} onClick={() => poner({ pendientes: !filtros.pendientes })}>
                Pendientes de Líder ({n(cuenta.pendientes)})
              </button>
              {hayFiltros(filtros) && <button type="button" className="secundario art-quitar" onClick={() => cambiar({ filtros: SIN_FILTROS })}>Quitar filtros</button>}
            </div>
            <div className="art-lista-cab">
              <p className="da-cuantos" aria-live="polite">
                {sinMarcar ? 'No hay ninguna casilla marcada.' : visibles.length === 0 ? 'Ninguno coincide.' : `${n(visibles.length)} ${visibles.length === 1 ? 'artículo' : 'artículos'}`}
                {visibles.length > 0 && visibles.length < lista.length && <span className="suave"> de {n(lista.length)}</span>}
              </p>
              <label className="art-orden siempre">Agrupar por
                <select value={agrupado} onChange={(e) => cambiar({ agrupar: e.target.value as Vista['agrupar'] })}>
                  <option value="">Sin agrupar</option>
                  <option value="familia">Familia</option>
                  {apartados && <option value="grupo">Grupo/modelo</option>}
                </select>
              </label>
              {/* En la pantalla estrecha, y dentro de los bloques, no hay cabeceras de columna que pulsar. */}
              <label className={`art-orden${bloques ? ' siempre' : ''}`}>Ordenar por
                <select value={`${por}-${sentido}`} onChange={(e) => { const [o, s] = e.target.value.split('-'); cambiar({ por: o as Orden, sentido: s as Sentido }) }}>
                  <option value="codigo-asc">Código</option><option value="codigo-desc">Código, al revés</option>
                  <option value="descripcion-asc">Descripción, de la A a la Z</option><option value="descripcion-desc">Descripción, de la Z a la A</option>
                  <option value="pvp-asc">Precio, primero el menor</option><option value="pvp-desc">Precio, primero el mayor</option>
                </select>
              </label>
            </div>
            {sinMarcar ? (
              <FilaFicha tono="neutra" accion={<button type="button" className="secundario" onClick={() => poner({ tipo: TIPOS })}>Marcar todas</button>}>
                Has quitado {casillas.map((t) => `«${TEXTO_TIPO[t]}»`).join(casillas.length > 2 ? ', ' : ' y ')}: por eso no sale ningún artículo. Marca lo que quieras ver.
              </FilaFicha>
            ) : visibles.length > 0 && bloques && agrupado ? (
              <BloquesArticulos key={agrupado} que={agrupado} bloques={bloques} buscando={q.trim()} cliente={cliente} por={por} sentido={sentido}
                alOrdenar={(o, s) => cambiar({ por: o, sentido: s })} alEditar={(a) => abrir({ tipo: 'form', articulo: a })} />
            ) : visibles.length > 0 ? (
              <ListaArticulos cliente={cliente} lista={visibles} por={por} sentido={sentido}
                alOrdenar={(o, s) => cambiar({ por: o, sentido: s })} alEditar={(a) => abrir({ tipo: 'form', articulo: a })} />
            ) : cuenta.sinFiltros > 0 ? (
              <FilaFicha tono="neutra" accion={<button type="button" className="secundario" onClick={() => cambiar({ filtros: { ...SIN_FILTROS, estado: 'todos' } })}>Ver{cuenta.sinFiltros === 1 ? 'lo' : 'los'}</button>}>
                {q.trim() ? `Fuera de estos filtros hay ${n(cuenta.sinFiltros)} que ${cuenta.sinFiltros === 1 ? 'coincide' : 'coinciden'} con lo que buscas.` : 'Con estos filtros no queda ninguno.'}
              </FilaFicha>
            ) : <p className="suave">Prueba con menos palabras, o con una parte del código.</p>}
          </section>
        )}
    </FichaV2>
  )
}

/** Sin artículos todavía: las dos maneras de empezar. */
function Vacio({ alImportar, alCrear }: { alImportar: () => void; alCrear: () => void }) {
  return (
    <section className="fv-tarjeta art-vacio" aria-labelledby="art-vacio">
      <h2 id="art-vacio">Todavía no hay artículos</h2>
      <p>El buscador, los filtros y «Agrupar por» salen aquí en cuanto haya alguno. Puedes empezar de dos maneras.</p>
      <div>
        <div>
          <h3>Traerlos de Líder</h3>
          <p>Exporta en Líder la lista de artículos a Excel o CSV y cárgala aquí. Verás qué entra antes de confirmar.</p>
          <button type="button" onClick={alImportar}>Importar de Líder</button>
        </div>
        <div>
          <h3>Dar de alta uno a mano</h3>
          <p>Para algo que aún no está en Líder. Queda marcado como «pendiente de Líder» hasta que llegue en una importación.</p>
          <button type="button" className="secundario" onClick={alCrear}>Nuevo artículo</button>
        </div>
      </div>
    </section>
  )
}
