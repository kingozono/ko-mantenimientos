// Datos → Artículos → Nuevo o Editar (#545): los dados de alta a mano. De los de Líder solo se cambian la familia y el grupo/modelo
// (Director, 24/12/2026; la base lo exige igualmente): lo demás se corrige en Líder. [C-PC]
// Desde el 24/12/2026 la familia y el grupo/modelo se eligen de los que existen y, si no está, se crea confirmándolo, sin perder lo escrito.
import { Fragment, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../../lib/sesion'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../../lib/escritura'
import { aCentimos, aPorcentaje, guardarArticulo, type Articulo } from '../../lib/articulos'
import { TEXTO, type Apartados, type Que } from '../../lib/clasificacionArticulos'
import { FormApartado } from './FormApartado'
import { SelectorApartado, sinElegir, type Elegido } from './SelectorApartado'

const QUE = ['familia', 'grupo'] as const

/** Alta a mano (o cambio de uno dado de alta a mano). Queda «pendiente de Líder» hasta que llegue en una importación. */
export function FormArticulo({ cliente, perfil, actual, existentes, apartados = null, alTerminar, alCancelar }: {
  /** null: la base aún no los tiene; la familia es un texto y no hay grupos. */
  apartados?: Apartados
  cliente: SupabaseClient; perfil: Perfil; actual: Articulo | null; existentes: Articulo[]; alTerminar: (t: string) => void; alCancelar: () => void
}) {
  const [codigo, setCodigo] = useState(actual?.codigo ?? '')
  const [descripcion, setDescripcion] = useState(actual?.descripcion ?? '')
  const [pvp, setPvp] = useState(actual?.pvp_centimos == null ? '' : (actual.pvp_centimos / 100).toFixed(2).replace('.', ','))
  const [iva, setIva] = useState(actual ? String(actual.iva_porcentaje ?? '').replace('.', ',') : '21')
  const [servicio, setServicio] = useState<boolean | null>(actual ? actual.es_servicio : false)
  const [unidad, setUnidad] = useState(actual?.unidad ?? '')
  const [familia, setFamilia] = useState(actual?.familia_nombre ?? '')
  const [elegidos, setElegidos] = useState<Record<Que, Elegido>>({
    familia: { id: actual?.familia_id ?? null, texto: actual?.familia_nombre ?? '' }, grupo: { id: actual?.grupo_id ?? null, texto: actual?.grupo_nombre ?? '' } })
  const [hay, setHay] = useState(apartados)
  const [creando, setCreando] = useState<{ que: Que; nombre: string } | null>(null)
  const cajas = { familia: useRef<HTMLInputElement>(null), grupo: useRef<HTMLInputElement>(null) }
  const [vigente, setVigente] = useState(actual?.vigente ?? true)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())

  const titulo = useRef<HTMLHeadingElement>(null)
  useEffect(() => { titulo.current?.focus() }, [])
  // Las familias que ya hay, para elegir la misma y no crear otra con una letra distinta; con su código, si lo tiene.
  const idFamilias = useId()
  const familias = useMemo(() => new Map(existentes.filter((a) => a.familia_nombre).map((a) => [a.familia_nombre!, a.familia_codigo])), [existentes])

  const deLider = actual?.origen === 'LIDER'
  const cod = codigo.trim()
  const choca = !actual && existentes.find((a) => a.codigo === cod)
  const pvpC = aCentimos(pvp), ivaP = aPorcentaje(iva)
  const algunSinElegir = !!hay && QUE.some((q) => sinElegir(elegidos[q]))
  // De uno de Líder se manda solo lo que cambia.
  const suyos = { ...(elegidos.familia.id !== (actual?.familia_id ?? null) && { familia_id: elegidos.familia.id }), ...(elegidos.grupo.id !== (actual?.grupo_id ?? null) && { grupo_id: elegidos.grupo.id }) }
  const mal = deLider ? algunSinElegir || Object.keys(suyos).length === 0 : !cod || !descripcion.trim() || Number.isNaN(pvpC) || Number.isNaN(ivaP) || !!choca || algunSinElegir

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    if (mal) return
    const datos = deLider ? { codigo: actual.codigo, descripcion: actual.descripcion, ...suyos } : { codigo: cod, descripcion: descripcion.trim(), pvp_centimos: pvpC, iva_porcentaje: ivaP, es_servicio: servicio,
      vigente, unidad: unidad.trim() || null,
      ...(hay ? { familia_id: elegidos.familia.id, grupo_id: elegidos.grupo.id } : { familia_nombre: familia.trim() || null,
        familia_codigo: familia.trim() === (actual?.familia_nombre ?? '') ? actual?.familia_codigo ?? null : familias.get(familia.trim()) ?? null }) }
    setOcupado(true); setError(null)
    const r = await guardarArticulo(cliente, perfil.id, clave.current.para(JSON.stringify(datos)), datos)
    setOcupado(false)
    if (!r.error) { clave.current.olvidar(); alTerminar(deLider ? `Guardados la familia y el grupo del artículo ${cod}.` : actual ? `Guardado el artículo ${cod}.` : `Dado de alta el artículo ${cod}, pendiente de darlo de alta en Líder.`); return }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  return (
    <form className="fv-tarjeta form-articulo" onSubmit={(e) => void enviar(e)} aria-label={deLider ? 'Cambiar familia o grupo' : actual ? 'Cambiar artículo' : 'Nuevo artículo'}>
      <h2 ref={titulo} tabIndex={-1}>{actual ? `Artículo ${actual.codigo}` : 'Nuevo artículo'}</h2>
      {deLider ? <p>{actual.descripcion}. <span className="suave">Aquí solo se cambian su familia y su grupo/modelo; lo demás se corrige en Líder. Las importaciones no cambian lo que pongas, salvo que se pida.</span></p>
        : <p className="suave pequeno">Queda como «pendiente de Líder». Cuando se dé de alta en Líder con el mismo código y se importe, pasará a ser de Líder.</p>}
      <fieldset disabled={ocupado}>
        {!deLider && (
          <>
            <label className="campo">Código *
              <input value={codigo} onChange={(e) => setCodigo(e.target.value)} disabled={!!actual} required spellCheck={false} />
            </label>
            {choca && <p className="error" role="alert">Ya existe el artículo {choca.codigo}: {choca.descripcion}.</p>}
            <label className="campo">Descripción *<input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} required /></label>
            <label className="campo">Precio de venta (€)<input inputMode="decimal" value={pvp} onChange={(e) => setPvp(e.target.value)} placeholder="0,00" /></label>
            {Number.isNaN(pvpC) && <p className="error">El precio no se entiende.</p>}
            <label className="campo">IVA (%)<input inputMode="decimal" value={iva} onChange={(e) => setIva(e.target.value)} /></label>
            {Number.isNaN(ivaP) && <p className="error">El IVA no se entiende.</p>}
            <label className="campo">Unidad<input value={unidad} onChange={(e) => setUnidad(e.target.value)} placeholder="Unidades, horas…" /></label>
          </>
        )}
        {hay ? QUE.map((q) => (
          <Fragment key={q}>
            <SelectorApartado que={q} lista={hay[q]} familias={hay.familia} valor={elegidos[q]} creando={creando?.que === q} entrada={cajas[q]}
              alCambiar={(v) => { setElegidos((e) => ({ ...e, [q]: v })); if (creando?.que === q) setCreando(null) }} alCrear={(nombre) => setCreando({ que: q, nombre })} />
            {creando?.que === q && (
              <FormApartado key={creando.nombre} que={q} confirmar cliente={cliente} perfil={perfil} lista={hay[q]} familias={hay.familia} nombreInicial={creando.nombre}
                alTerminar={(x) => { setHay({ ...hay, [q]: [...hay[q], x] }); setElegidos((e) => ({ ...e, [q]: { id: x.id, texto: x.nombre } })); setCreando(null); cajas[q].current?.focus() }}
                alCancelar={() => { setCreando(null); cajas[q].current?.focus() }} />
            )}
          </Fragment>
        )) : (
          <>
            <label className="campo">Familia<input value={familia} onChange={(e) => setFamilia(e.target.value)} list={idFamilias} /></label>
            <datalist id={idFamilias}>{[...familias.keys()].sort().map((f) => <option key={f} value={f} />)}</datalist>
          </>
        )}
        {!deLider && (
          <>
            <label className="filtro-casilla"><input type="checkbox" checked={servicio === true} onChange={(e) => setServicio(e.target.checked)} /> Es un servicio (mano de obra, desplazamiento…)</label>
            <label className="filtro-casilla"><input type="checkbox" checked={vigente} onChange={(e) => setVigente(e.target.checked)} /> Vigente</label>
          </>
        )}
      </fieldset>
      {hay && !creando && QUE.filter((q) => sinElegir(elegidos[q])).map((q) => (
        <p key={q} className="suave">Para guardar el artículo, elige {TEXTO[q].el} {TEXTO[q].uno} de la lista, créal{q === 'familia' ? 'a' : 'o'} o deja la casilla vacía.</p>
      ))}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="art-acciones">
        <button type="submit" className="boton" disabled={ocupado || mal}>{ocupado ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" className="boton secundario" disabled={ocupado} onClick={alCancelar}>Cancelar</button>
      </div>
    </form>
  )
}
