// Configurar → Datos → Familias de artículos y Grupos/modelos de artículos (administración, 24/12/2026). La misma pantalla para las
// dos cosas: código, nombre, de quién cuelga (o de qué familia es), cuántos artículos tiene y si está activa; al pulsar el nombre
// se ven sus artículos. Alta, cambio y desactivar: Oficina y Administración (la base lo exige igualmente). Nada se borra. No tienen
// que ver con los modelos de equipos. [C-PC]
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { TEXTO, arbolApartados, guardarApartado, leerApartados, leerArticulosDe, normalizarNombre, type Apartado, type Apartados, type ArticuloDeApartado, type Que } from '../lib/clasificacionArticulos'
import { CabeceraDatos } from '../componentes/datos/CabeceraDatos'
import { FichaV2, FilaFicha } from '../componentes/ficha/PiezasFicha'
import { FormApartado } from '../componentes/articulos/FormApartado'
import { BotonPeligro } from '../componentes/ui/BotonPeligro'
import { Insignia } from '../componentes/ui/Piezas'

type Modo = { tipo: 'lista' } | { tipo: 'form'; uno: Apartado | null } | { tipo: 'desactivar'; uno: Apartado }
const NINGUNO: Apartado[] = []
const PRIMEROS = 50
const n = (x: number) => x.toLocaleString('es-ES')
const enlace = (que: Que, x: Apartado) => `/datos/articulos?${que}=${que === 'familia' ? 'f' : 'g'}${x.id}&estado=todos`

export function ApartadosArticulos({ que, cliente, perfil }: { que: Que; cliente: SupabaseClient; perfil: Perfil }) {
  const t = TEXTO[que], a = que === 'familia' ? 'a' : 'o'
  const [lectura, setLectura] = useState<Apartados | { error: string } | undefined>(undefined)
  const [vez, setVez] = useState(0)
  const [modo, setModo] = useState<Modo>({ tipo: 'lista' })
  const [abierto, setAbierto] = useState<number | null>(null)
  const [q, setQ] = useState('')
  const [desactivados, setDesactivados] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const clave = useRef(new ClaveGuardado())
  const pregunta = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    let vivo = true
    leerApartados(cliente).then((l) => { if (vivo) setLectura(l) }).catch((e: Error) => { if (vivo) setLectura({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, vez])
  useEffect(() => { if (modo.tipo === 'desactivar') pregunta.current?.focus() }, [modo])

  const leido = lectura && 'familia' in lectura ? lectura : null
  const lista = leido?.[que] ?? NINGUNO, familias = leido?.familia ?? NINGUNO
  const arbol = useMemo(() => arbolApartados(lista), [lista])
  const deFamilias = useMemo(() => arbolApartados(familias), [familias])
  const visibles = useMemo(() => {
    const encima = (f: Apartado) => { const g = f.familia_id == null ? undefined : deFamilias.porId.get(f.familia_id); return que === 'familia' ? arbol.encima(f) : g ? deFamilias.ruta(g) : '' }
    const palabras = normalizarNombre(q).split(' ').filter(Boolean)
    return arbol.enOrden.map(({ f }) => ({ f, encima: encima(f) })).filter(({ f, encima: e }) => {
      const donde = normalizarNombre(`${f.codigo ?? ''} ${f.nombre} ${e}`)
      return (f.activo || desactivados) && palabras.every((p) => donde.includes(p))
    })
  }, [arbol, deFamilias, que, q, desactivados])
  const inactivos = lista.filter((f) => !f.activo).length

  const abrir = (m: Modo) => { setAviso(null); setError(null); setModo(m) }
  const hecho = (texto: string) => { setAviso(texto); setError(null); setModo({ tipo: 'lista' }); setVez((v) => v + 1) }

  async function activar(f: Apartado, activo: boolean) {
    const datos = { id: f.id, activo }
    setOcupado(true); setError(null); setAviso(null)
    const r = await guardarApartado(cliente, perfil.id, que, clave.current.para(JSON.stringify(datos)), datos)
    setOcupado(false)
    if (!r.error) { clave.current.olvidar(); hecho(`${activo ? 'Activad' : 'Desactivad'}${a} ${t.el} ${t.uno} «${f.nombre}».`); return }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  return (
    <FichaV2>
      <CabeceraDatos activa={que} titulo={t.pestana}
        sub={que === 'familia' ? 'Para ordenar los artículos. Una familia puede colgar de otra.' : 'El Grupo/Modelo de Líder. Va aparte de la familia y no tiene que ver con los modelos de equipos.'}
        accion={leido && modo.tipo === 'lista' && <button type="button" onClick={() => abrir({ tipo: 'form', uno: null })}>{que === 'familia' ? 'Nueva' : 'Nuevo'} {t.uno}</button>} />
      {aviso && <FilaFicha tono="info" rol="status">{aviso}</FilaFicha>}
      {error && <FilaFicha tono="error" rol="alert">{error}</FilaFicha>}

      {lectura === undefined ? <p className="suave">Cargando…</p>
        : lectura === null ? <FilaFicha tono="neutra" rol="status">{t.pestana}: todavía no están en la base de datos. Cuando se active, aparecerán aquí.</FilaFicha>
        : 'error' in lectura ? (
          <FilaFicha tono="error" rol="alert" accion={<button type="button" className="secundario" onClick={() => { setLectura(undefined); setVez((v) => v + 1) }}>Reintentar</button>}>
            No se han podido leer: {lectura.error}
          </FilaFicha>
        )
        : modo.tipo === 'form' ? (
          <FormApartado que={que} cliente={cliente} perfil={perfil} lista={lista} familias={familias} actual={modo.uno} alCancelar={() => abrir({ tipo: 'lista' })}
            alTerminar={(f) => hecho(`${modo.uno ? 'Guardad' : 'Cread'}${a} ${t.el} ${t.uno} «${f.nombre}».`)} />
        )
        : modo.tipo === 'desactivar' ? (
          <section className="fv-tarjeta fam-form" aria-labelledby="fam-des">
            <h2 id="fam-des" ref={pregunta} tabIndex={-1}>¿Desactivar «{modo.uno.nombre}»?</h2>
            <p>{modo.uno.articulos === 0 ? 'No tiene ningún artículo.' : modo.uno.articulos === 1 ? `Tiene 1 artículo, que l${a} conserva.` : `Tiene ${n(modo.uno.articulos)} artículos, que l${a} conservan.`}
              {' '}Ya no se podrá elegir en otro artículo. No se borra: se puede volver a activar.</p>
            <div className="art-acciones">
              <BotonPeligro confirma disabled={ocupado} onClick={() => void activar(modo.uno, false)}>{ocupado ? 'Guardando…' : 'Sí, desactivar'}</BotonPeligro>
              <button type="button" className="secundario" disabled={ocupado} onClick={() => abrir({ tipo: 'lista' })}>Cancelar</button>
            </div>
          </section>
        )
        : lista.length === 0 ? (
          <section className="fv-tarjeta fam-form">
            <h2>Todavía no hay {t.varios}</h2>
            <p>Crea {t.un} aquí, al dar de alta un artículo o al importar un fichero que {que === 'familia' ? 'las' : 'los'} traiga.</p>
          </section>
        )
        : (
          <section className="fv-tarjeta da-contenido fam-contenido" aria-label={`Lista de ${t.varios}`}>
            <div className="datos-barra">
              <label className="campo">Buscar<input type="search" value={q} placeholder="Código o nombre" onChange={(e) => setQ(e.target.value)} /></label>
              {inactivos > 0 && <label className="filtro-casilla"><input type="checkbox" checked={desactivados} onChange={(e) => setDesactivados(e.target.checked)} /> Ver también {que === 'familia' ? 'las desactivadas' : 'los desactivados'} ({n(inactivos)})</label>}
            </div>
            <p className="da-cuantos" aria-live="polite">{visibles.length === 0 ? `${t.ninguna} coincide.` : `${n(visibles.length)} ${visibles.length === 1 ? t.uno : t.varios}`}</p>
            {visibles.length > 0 && (
              <table className={`fam-tabla fam-de-${que}`}>
                <thead><tr><th scope="col" className="fam-c-codigo">Código</th><th scope="col">Nombre</th><th scope="col">{t.de}</th>
                  <th scope="col" className="fam-c-cuantos">Artículos</th><th scope="col" className="fam-c-estado">Estado</th><th scope="col" className="fam-c-acciones"><span className="oculto-visual">Acciones</span></th></tr></thead>
                <tbody>
                  {visibles.map(({ f, encima }) => (
                    <Fragment key={f.id}>
                      <tr className={f.activo ? undefined : 'apagada'}>
                        <td className="fam-c-codigo">{f.codigo}</td>
                        <th scope="row"><button type="button" className="fam-nombre" aria-expanded={abierto === f.id} onClick={() => setAbierto(abierto === f.id ? null : f.id)}>{f.nombre}</button></th>
                        <td className="fam-c-padre">{encima}</td>
                        <td className="fam-c-cuantos">{n(f.articulos)}<span className="fam-solo-movil"> {f.articulos === 1 ? 'artículo' : 'artículos'}</span></td>
                        <td className="fam-c-estado"><Insignia tono={f.activo ? 'ok' : 'neutra'}>{f.activo ? t.Activo : t.Desactivado}</Insignia></td>
                        <td className="fam-c-acciones">
                          <button type="button" className="secundario" aria-label={`Editar ${f.nombre}`} disabled={ocupado} onClick={() => abrir({ tipo: 'form', uno: f })}>Editar</button>
                          {f.activo ? <BotonPeligro aria-label={`Desactivar ${f.nombre}`} disabled={ocupado} onClick={() => abrir({ tipo: 'desactivar', uno: f })}>Desactivar</BotonPeligro>
                            : <button type="button" className="secundario" aria-label={`Activar ${f.nombre}`} disabled={ocupado} onClick={() => void activar(f, true)}>Activar</button>}
                        </td>
                      </tr>
                      {abierto === f.id && <tr className="fam-detalle"><td colSpan={6}><SusArticulos que={que} cliente={cliente} uno={f} conMas={que === 'familia' && arbol.debajo(f.id).size > 0} /></td></tr>}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )}
    </FichaV2>
  )
}

/** Los primeros artículos y el enlace a todos, en Artículos y con el filtro puesto. */
function SusArticulos({ que, cliente, uno, conMas }: {
  que: Que; cliente: SupabaseClient; uno: Apartado
  /** De esta familia cuelgan otras: en Artículos salen también los suyos. */
  conMas: boolean
}) {
  const [lista, setLista] = useState<ArticuloDeApartado[] | { error: string } | undefined>(undefined)
  useEffect(() => {
    let vivo = true
    leerArticulosDe(cliente, que, uno.id, PRIMEROS).then((l) => { if (vivo) setLista(l) }).catch((e: Error) => { if (vivo) setLista({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, que, uno.id])
  return (
    <div className="fam-articulos">
      {lista === undefined ? <p className="suave">Leyendo sus artículos…</p>
        : 'error' in lista ? <p className="error" role="alert">No se han podido leer sus artículos: {lista.error}</p>
        : (
          <>
            {lista.length === 0 ? <p className="suave">No tiene ningún artículo{conMas && ' directamente'}.</p> : (
              <ul aria-label={`Artículos de ${uno.nombre}`}>
                {lista.map((x) => <li key={x.id}><span className="art-codigo">{x.codigo}</span> {x.descripcion}{!x.vigente && <span className="suave pequeno"> · no vigente</span>}</li>)}
              </ul>
            )}
            {(lista.length > 0 || conMas) && (
              <Link className="boton secundario" to={enlace(que, uno)}>
                {conMas ? 'Ver en Artículos, con los de las que cuelgan de ella' : uno.articulos > lista.length ? `Ver los ${n(uno.articulos)} en Artículos` : 'Ver en Artículos'}
              </Link>
            )}
          </>
        )}
    </div>
  )
}
