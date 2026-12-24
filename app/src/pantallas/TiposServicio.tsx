// Configurar → Datos → Tipos de servicio (administración, 24/12/2026): cada empresa pone los suyos, con sus parámetros. La oficina
// los ve; solo administración los crea y los cambia (la base de datos lo exige igualmente). Nada se borra: se desactivan. [C-PC]
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import {
  TEXTO_DONDE_TIPO, TEXTO_MOVIMIENTO, TIPOS_DE_SIEMPRE, guardarTipoServicio, leerTiposConPlanes, movimientosDe,
  type DondeTipo, type Movimiento, type TipoEntrada, type TipoServicio,
} from '../lib/tiposServicio'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { CabeceraDatos } from '../componentes/datos/CabeceraDatos'
import { FichaV2, FilaFicha } from '../componentes/ficha/PiezasFicha'
import { claseConfirmaPeligro } from '../componentes/ui/BotonPeligro'
import { Insignia } from '../componentes/ui/Piezas'

type Modo = { tipo: 'lista' } | { tipo: 'form'; actual: TipoServicio | null }
const textoPlanes = (n: number) => (n === 0 ? 'Ningún plan' : n === 1 ? '1 plan' : `${n} planes`)

export function TiposServicio({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const admin = perfil.rol === 'administracion'
  const [lectura, setLectura] = useState<TipoServicio[] | null | { error: string } | undefined>(undefined)
  const [modo, setModo] = useState<Modo>({ tipo: 'lista' })
  const [aviso, setAviso] = useState<string | null>(null)
  const [vez, setVez] = useState(0)
  useEffect(() => {
    let vivo = true
    leerTiposConPlanes(cliente).then((l) => { if (vivo) setLectura(l) }).catch((e: Error) => { if (vivo) setLectura({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, vez])

  const lista = Array.isArray(lectura) ? lectura : null
  const abrir = (actual: TipoServicio | null) => { setAviso(null); setModo({ tipo: 'form', actual }) }
  return (
    <FichaV2>
      <CabeceraDatos activa="tipos-servicio" titulo="Tipos de servicio"
        sub={`Cómo se presta el servicio de cada plan: dónde se hace y cómo se mueve el equipo.${admin ? '' : ' Solo los cambia administración.'}`}
        accion={admin && lista && modo.tipo === 'lista' && <button type="button" onClick={() => abrir(null)}>Nuevo tipo de servicio</button>} />
      {aviso && <FilaFicha tono="info" rol="status">{aviso}</FilaFicha>}
      {lectura === undefined ? <p className="suave">Cargando…</p>
        : lectura === null ? (
          <>
            <FilaFicha tono="neutra" rol="status">Los tipos de servicio todavía no se pueden cambiar: falta activarlos en la base de datos. Mientras tanto valen los de siempre.</FilaFicha>
            <Lista tipos={TIPOS_DE_SIEMPRE} />
          </>
        )
        : 'error' in lectura ? (
          <FilaFicha tono="error" rol="alert" accion={<button type="button" className="secundario" onClick={() => { setLectura(undefined); setVez((v) => v + 1) }}>Reintentar</button>}>
            No se han podido leer los tipos de servicio: {lectura.error}
          </FilaFicha>
        )
        : modo.tipo === 'form' ? (
          <FormTipo cliente={cliente} perfil={perfil} actual={modo.actual} alCancelar={() => setModo({ tipo: 'lista' })}
            alTerminar={(t) => { setAviso(t); setModo({ tipo: 'lista' }); setVez((v) => v + 1) }} />
        )
        : <Lista tipos={lectura} alEditar={admin ? abrir : undefined} />}
    </FichaV2>
  )
}

function Lista({ tipos, alEditar }: { tipos: TipoServicio[]; alEditar?: (t: TipoServicio) => void }) {
  if (tipos.length === 0) return <p className="suave">Todavía no hay ninguno.</p>
  return (
    <section className="fv-tarjeta ts-lista" aria-label="Lista de tipos de servicio">
      <table className="ts-tabla">
        <thead><tr><th scope="col">Nombre</th><th scope="col">Dónde se hace</th><th scope="col">Cómo se mueve el equipo</th><th scope="col">Planes que lo usan</th>
          {alEditar && <th scope="col"><span className="solo-lector">Acciones</span></th>}</tr></thead>
        <tbody>
          {tipos.map((t) => (
            <tr key={t.codigo}>
              <th scope="row">
                <span className="ts-nombre">{t.nombre}</span> {t.activo ? <Insignia tono="ok">Activo</Insignia> : <Insignia tono="neutra">Desactivado</Insignia>}
                {t.explicacion && <span className="ts-explicacion">{t.explicacion}</span>}
              </th>
              <td data-titulo="Dónde se hace">{TEXTO_DONDE_TIPO[t.donde_se_hace]}</td>
              <td data-titulo="El equipo">{TEXTO_MOVIMIENTO[t.movimiento]}</td>
              <td data-titulo="Planes que lo usan">{t.planes === undefined ? '—' : textoPlanes(t.planes)}</td>
              {alEditar && <td className="ts-accion"><button type="button" className="secundario" aria-label={`Editar ${t.nombre}`} onClick={() => alEditar(t)}>Editar</button></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

/** Alta o cambio. «Dónde se hace» y «Cómo se mueve» quedan fijos si algún plan ya lo usa: para otra forma de hacerlo, otro tipo. */
function FormTipo({ cliente, perfil, actual, alTerminar, alCancelar }: {
  cliente: SupabaseClient; perfil: Perfil; actual: TipoServicio | null; alTerminar: (t: string) => void; alCancelar: () => void
}) {
  const [nombre, setNombre] = useState(actual?.nombre ?? '')
  const [explicacion, setExplicacion] = useState(actual?.explicacion ?? '')
  const [donde, setDonde] = useState<DondeTipo | ''>(actual?.donde_se_hace ?? '')
  const [movimiento, setMovimiento] = useState<Movimiento | ''>(actual?.movimiento ?? '')
  const [orden, setOrden] = useState(actual ? String(actual.orden) : '')
  const [activo, setActivo] = useState(actual?.activo ?? true)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  const titulo = useRef<HTMLHeadingElement>(null)
  useEffect(() => { titulo.current?.focus() }, [])

  const planes = actual?.planes ?? 0
  const fijo = planes > 0
  const formas = donde ? movimientosDe(donde) : []
  const desactiva = !!actual?.activo && !activo
  const elegirDonde = (d: DondeTipo) => { setDonde(d); const m = movimientosDe(d); setMovimiento((x) => (x && m.includes(x) ? x : m.length === 1 ? m[0] : '')) }

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    if (ocupado) return
    setError(null)
    if (!nombre.trim()) { setError('Ponle un nombre.'); return }
    if (!donde || !movimiento) { setError('Di dónde se hace y cómo se mueve el equipo.'); return }
    if (orden.trim() !== '' && !/^[1-9]\d{0,3}$/.test(orden.trim())) { setError('El orden tiene que ser un número entre 1 y 9999.'); return }
    if (actual && orden.trim() === '') { setError('Falta el orden.'); return }
    const datos: TipoEntrada = { nombre: nombre.trim(), explicacion: explicacion.trim() || null, donde_se_hace: donde, movimiento,
      ...(orden.trim() ? { orden: Number(orden) } : {}) }
    let tipo: TipoEntrada = datos
    if (actual) {
      // Solo lo que cambia: así no se pisa lo que otra persona haya tocado entretanto.
      const nuevo = { ...datos, activo }
      tipo = Object.fromEntries((Object.keys(nuevo) as (keyof typeof nuevo)[]).filter((k) => nuevo[k] !== actual[k]).map((k) => [k, nuevo[k]]))
      if (Object.keys(tipo).length === 0) { setError('No hay cambios que guardar.'); return }
      tipo.codigo = actual.codigo
    }
    setOcupado(true)
    const r = await guardarTipoServicio(cliente, perfil.id, clave.current.para(JSON.stringify(tipo)), tipo)
    setOcupado(false)
    if (!r.error) { clave.current.olvidar(); alTerminar(actual ? `Guardado «${nombre.trim()}».` : `Creado «${nombre.trim()}». Ya se puede elegir en los planes.`); return }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  return (
    <form className="fv-tarjeta ts-form" onSubmit={(e) => void enviar(e)} aria-label={actual ? 'Cambiar tipo de servicio' : 'Nuevo tipo de servicio'}>
      <h2 ref={titulo} tabIndex={-1}>{actual ? actual.nombre : 'Nuevo tipo de servicio'}</h2>
      {fijo && (
        <FilaFicha tono="neutra">
          {planes === 1 ? 'Lo usa 1 plan' : `Lo usan ${planes} planes`}: no se puede cambiar dónde se hace ni cómo se mueve el equipo. Si lo necesitas de otra forma, crea otro tipo y desactiva este.
        </FilaFicha>
      )}
      <fieldset disabled={ocupado}>
        <label className="campo">Nombre *<input value={nombre} maxLength={60} required onChange={(e) => setNombre(e.target.value)} autoComplete="off" /></label>
        <label className="campo">Explicación<textarea rows={2} maxLength={300} value={explicacion} onChange={(e) => setExplicacion(e.target.value)} />
          <span className="suave pequeno">Se ve en el plan al elegir este tipo.</span></label>
        <label className="campo">Dónde se hace *
          <select value={donde} disabled={fijo} required onChange={(e) => elegirDonde(e.target.value as DondeTipo)}>
            <option value="" disabled>Elige…</option>
            {(Object.keys(TEXTO_DONDE_TIPO) as DondeTipo[]).map((d) => <option key={d} value={d}>{TEXTO_DONDE_TIPO[d]}</option>)}
          </select>
          <span className="suave pequeno">{donde === 'REMOTO' ? 'A distancia: el plan conserva su «Dónde se hace».' : 'Al elegir este tipo en un plan, su «Dónde se hace» se pone solo.'}</span></label>
        <label className="campo">Cómo se mueve el equipo *
          <select value={movimiento} disabled={fijo || formas.length < 2} required onChange={(e) => setMovimiento(e.target.value as Movimiento)}>
            <option value="" disabled>{donde ? 'Elige…' : 'Elige antes dónde se hace'}</option>
            {formas.map((m) => <option key={m} value={m}>{TEXTO_MOVIMIENTO[m]}</option>)}
          </select></label>
        <label className="campo">Orden en la lista<input inputMode="numeric" value={orden} onChange={(e) => setOrden(e.target.value)} placeholder={actual ? undefined : 'Al final'} />
          <span className="suave pequeno">Los números más bajos salen antes.</span></label>
        {actual && <label className="filtro-casilla"><input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> Activo</label>}
      </fieldset>
      {desactiva && <p className="aviso-linea" role="status">Al guardar, deja de ofrecerse en los planes.{fijo ? ` ${planes === 1 ? 'El plan que lo tiene lo conserva' : `Los ${planes} planes que lo tienen lo conservan`}.` : ''} Se puede volver a activar.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="ts-botones">
        <button type="submit" className={desactiva ? claseConfirmaPeligro : undefined} disabled={ocupado}>{ocupado ? 'Guardando…' : desactiva ? 'Guardar y desactivar' : 'Guardar'}</button>
        <button type="button" className="secundario" disabled={ocupado} onClick={alCancelar}>Cancelar</button>
      </div>
    </form>
  )
}
