// Configurar → Datos → Coberturas (administración, 24/12/2026): qué cubre cada una, qué deja fuera según la causa y cuántos viajes incluye.
// La oficina las ve; solo administración las crea y las cambia (la base lo exige igualmente). Nada se borra: se desactivan. [C-PC]
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { CAUSAS, TEXTO_CAUSA, guardarCobertura, leerCoberturasDatos, textoCausas, textoViajes, type Causa, type Cobertura, type CoberturaEntrada } from '../lib/coberturas'
import { arbolApartados, leerApartados, type Apartado } from '../lib/clasificacionArticulos'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { CabeceraDatos } from '../componentes/datos/CabeceraDatos'
import { FichaV2, FilaFicha } from '../componentes/ficha/PiezasFicha'
import { SelectorFamilia } from '../componentes/SelectorFamilia'
import { claseConfirmaPeligro } from '../componentes/ui/BotonPeligro'
import { Insignia } from '../componentes/ui/Piezas'

type Lectura = { coberturas: Cobertura[]; familias: Apartado[] }
type Modo = { tipo: 'lista' } | { tipo: 'form'; actual: Cobertura | null }
const textoPlanes = (n: number) => (n === 0 ? 'Ningún plan' : n === 1 ? '1 plan' : `${n} planes`)

/** «Filtros y Fusibles; en Murales ambiente, también Lámparas». */
function textoAlcance(c: Cobertura, nombre: (id: number) => string): string {
  if (c.alcance === 'TODAS') return 'Todas las piezas'
  if (c.familias.length === 0) return 'Todavía nada: faltan las familias'
  const grupos = new Map<number | null, string[]>()
  for (const f of c.familias) grupos.set(f.modelo_familia_id, [...(grupos.get(f.modelo_familia_id) ?? []), nombre(f.familia_id)])
  const lista = (x: string[]) => new Intl.ListFormat('es').format(x)
  const general = grupos.get(null)
  return [general && lista(general), ...[...grupos].filter(([m]) => m !== null).map(([m, x]) => `en ${nombre(m!)}, ${general ? 'también ' : ''}${lista(x)}`)].filter(Boolean).join('; ')
}
function textoFuera(c: Cobertura, nombre: (id: number) => string): string[] {
  const grupos = new Map<number, Causa[]>()
  for (const e of c.exclusiones) grupos.set(e.familia_id, [...(grupos.get(e.familia_id) ?? []), e.causa])
  return [...(c.alcance === 'FAMILIAS' ? ['Lo demás'] : []), ...[...grupos].map(([f, causas]) => `${nombre(f)} por ${textoCausas(causas)}`), ...(c.cubre_mal_uso ? [] : ['Mal uso evidente'])]
}

export function Coberturas({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const admin = perfil.rol === 'administracion'
  const [lectura, setLectura] = useState<Lectura | null | { error: string } | undefined>(undefined)
  const [modo, setModo] = useState<Modo>({ tipo: 'lista' })
  const [aviso, setAviso] = useState<string | null>(null)
  const [vez, setVez] = useState(0)
  useEffect(() => {
    let vivo = true
    Promise.all([leerCoberturasDatos(cliente), leerApartados(cliente)])
      .then(([c, a]) => { if (vivo) setLectura(c && a ? { coberturas: c, familias: a.familia } : null) })
      .catch((e: Error) => { if (vivo) setLectura({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, vez])
  const lista = lectura && 'coberturas' in lectura ? lectura : null
  const abrir = (actual: Cobertura | null) => { setAviso(null); setModo({ tipo: 'form', actual }) }
  return (
    <FichaV2>
      <CabeceraDatos activa="coberturas" titulo="Coberturas"
        sub={`Qué incluye el servicio de cada plan: piezas, viajes y lo que queda fuera.${admin ? '' : ' Solo las cambia administración.'}`}
        accion={admin && lista && modo.tipo === 'lista' && <button type="button" onClick={() => abrir(null)}>Nueva cobertura</button>} />
      {aviso && <FilaFicha tono="info" rol="status">{aviso}</FilaFicha>}
      {lectura === undefined ? <p className="suave">Cargando…</p>
        : lectura === null ? <FilaFicha tono="neutra" rol="status">Las coberturas todavía no se pueden cambiar aquí: falta activarlas en la base de datos. Mientras tanto, lo que cubre cada una se marca en la ficha de cada modelo.</FilaFicha>
        : 'error' in lectura ? (
          <FilaFicha tono="error" rol="alert" accion={<button type="button" className="secundario" onClick={() => { setLectura(undefined); setVez((v) => v + 1) }}>Reintentar</button>}>
            No se han podido leer las coberturas: {lectura.error}
          </FilaFicha>
        )
        : modo.tipo === 'form' ? (
          <FormCobertura cliente={cliente} perfil={perfil} actual={modo.actual} familias={lectura.familias} alCancelar={() => setModo({ tipo: 'lista' })}
            alTerminar={(t) => { setAviso(t); setModo({ tipo: 'lista' }); setVez((v) => v + 1) }} />
        )
        : <Lista {...lectura} alEditar={admin ? abrir : undefined} />}
    </FichaV2>
  )
}

function Lista({ coberturas, familias, alEditar }: Lectura & { alEditar?: (c: Cobertura) => void }) {
  const arbol = arbolApartados(familias)
  const nombre = (id: number) => arbol.porId.get(id)?.nombre ?? 'una familia que ya no está'
  return (
    <section className="fv-tarjeta ts-lista cob-lista" aria-label="Lista de coberturas">
      <table className="ts-tabla">
        <thead><tr><th scope="col">Nombre</th><th scope="col">Cubre</th><th scope="col">No cubre</th><th scope="col">Viajes incluidos</th><th scope="col">Planes</th>
          {alEditar && <th scope="col"><span className="solo-lector">Acciones</span></th>}</tr></thead>
        <tbody>
          {coberturas.map((c) => {
            const fuera = textoFuera(c, nombre)
            return (
              <tr key={c.codigo}>
                <th scope="row"><span className="ts-nombre">{c.nombre}</span> {c.activa ? <Insignia tono="ok">Activa</Insignia> : <Insignia tono="neutra">Desactivada</Insignia>}
                  {c.explicacion && <span className="ts-explicacion">{c.explicacion}</span>}</th>
                <td data-titulo="Cubre"><span>{textoAlcance(c, nombre)}</span></td>
                <td data-titulo="No cubre">{fuera.length === 0 ? <span className="suave">Nada puesto</span> : <span>{fuera.map((x) => <span key={x} className="cob-renglon">{x}</span>)}</span>}</td>
                <td data-titulo="Viajes incluidos">{textoViajes(c)}</td>
                <td data-titulo="Planes">{textoPlanes(c.planes)}</td>
                {alEditar && <td className="ts-accion"><button type="button" className="secundario" aria-label={`Editar ${c.nombre}`} onClick={() => alEditar(c)}>Editar</button></td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}

type FilaFamilia = { clave: number; familia: number | null; modelo: number | null }
type FilaExclusion = { clave: number; familia: number | null; causa: Causa | '' }
let siguiente = 0

function FormCobertura({ cliente, perfil, actual, familias, alTerminar, alCancelar }: {
  cliente: SupabaseClient; perfil: Perfil; actual: Cobertura | null; familias: Apartado[]; alTerminar: (t: string) => void; alCancelar: () => void
}) {
  const [nombre, setNombre] = useState(actual?.nombre ?? '')
  const [explicacion, setExplicacion] = useState(actual?.explicacion ?? '')
  const [alcance, setAlcance] = useState<Cobertura['alcance']>(actual?.alcance ?? 'FAMILIAS')
  const [cubre, setCubre] = useState<FilaFamilia[]>(() => (actual?.familias ?? []).map((f) => ({ clave: ++siguiente, familia: f.familia_id, modelo: f.modelo_familia_id })))
  const [fuera, setFuera] = useState<FilaExclusion[]>(() => (actual?.exclusiones ?? []).map((e) => ({ clave: ++siguiente, familia: e.familia_id, causa: e.causa })))
  const [malUso, setMalUso] = useState(actual?.cubre_mal_uso ?? false)
  const [ida, setIda] = useState(actual ? String(actual.viajes_ida ?? '') : '1')
  const [vuelta, setVuelta] = useState(actual ? String(actual.viajes_vuelta ?? '') : '1')
  const [orden, setOrden] = useState(actual ? String(actual.orden) : '')
  const [activa, setActiva] = useState(actual?.activa ?? true)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  const titulo = useRef<HTMLHeadingElement>(null)
  useEffect(() => { titulo.current?.focus() }, [])
  const planes = actual?.planes ?? 0
  const desactiva = !!actual?.activa && !activa
  const cambia = <T extends { clave: number }>(l: T[], c: number, x: Partial<T>) => l.map((f) => (f.clave === c ? { ...f, ...x } : f))

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    if (ocupado) return
    setError(null)
    if (!nombre.trim()) { setError('Ponle un nombre.'); return }
    if (![ida, vuelta].every((x) => /^\d{0,2}$/.test(x.trim()))) { setError('Los viajes tienen que ser un número entre 0 y 99, o quedar vacíos si no hay límite.'); return }
    if (orden.trim() !== '' && !/^[1-9]\d{0,3}$/.test(orden.trim())) { setError('El orden tiene que ser un número entre 1 y 9999.'); return }
    if (actual && orden.trim() === '') { setError('Falta el orden.'); return }
    if (alcance === 'FAMILIAS' && cubre.some((f) => f.familia == null)) { setError('Elige la familia de cada renglón de «Qué cubre», o quítalo.'); return }
    if (fuera.some((f) => f.familia == null || !f.causa)) { setError('Elige la familia y la causa de cada renglón de «Qué no cubre», o quítalo.'); return }
    const todo: Omit<Required<CoberturaEntrada>, 'codigo' | 'orden'> = {
      nombre: nombre.trim(), explicacion: explicacion.trim() || null, activa, alcance, cubre_mal_uso: malUso,
      viajes_ida: ida.trim() ? Number(ida) : null, viajes_vuelta: vuelta.trim() ? Number(vuelta) : null,
      familias: cubre.filter((f) => f.familia != null).map((f) => ({ familia_id: f.familia!, modelo_familia_id: f.modelo })),
      exclusiones: fuera.map((f) => ({ familia_id: f.familia!, causa: f.causa as Causa })),
    }
    let datos: CoberturaEntrada = { ...todo, ...(orden.trim() ? { orden: Number(orden) } : {}) }
    if (actual) {
      // Solo lo que cambia: así no se pisa lo que otra persona haya tocado entretanto.
      datos = Object.fromEntries(Object.entries(datos).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(actual[k as keyof Cobertura])))
      if (Object.keys(datos).length === 0) { setError('No hay cambios que guardar.'); return }
      datos.codigo = actual.codigo
    }
    setOcupado(true)
    const r = await guardarCobertura(cliente, perfil.id, clave.current.para(JSON.stringify(datos)), datos)
    setOcupado(false)
    if (!r.error) {
      clave.current.olvidar()
      const toca = !actual || ['alcance', 'familias', 'exclusiones', 'cubre_mal_uso'].some((k) => k in datos)
      alTerminar(`${actual ? 'Guardada' : 'Creada'} «${nombre.trim()}».${toca ? ' Los modelos en los que ha cambiado lo que se cubre hay que volver a revisarlos en su ficha.' : ''}`)
      return
    }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  return (
    <form className="fv-tarjeta ts-form cob-form" onSubmit={(e) => void enviar(e)} aria-label={actual ? 'Cambiar cobertura' : 'Nueva cobertura'}>
      <h2 ref={titulo} tabIndex={-1}>{actual ? actual.nombre : 'Nueva cobertura'}</h2>
      <fieldset disabled={ocupado}>
        <label className="campo">Nombre *<input value={nombre} maxLength={60} required onChange={(e) => setNombre(e.target.value)} autoComplete="off" /></label>
        <label className="campo">Explicación<textarea rows={2} maxLength={300} value={explicacion} onChange={(e) => setExplicacion(e.target.value)} />
          <span className="suave pequeno">Se ve en el plan al elegirla.</span></label>
        <label className="campo">Viajes de ida incluidos<input inputMode="numeric" value={ida} placeholder="Sin límite" onChange={(e) => setIda(e.target.value)} />
          <span className="suave pequeno">Recoger el equipo o ir al centro. Vacío: sin límite.</span></label>
        <label className="campo">Viajes de vuelta incluidos<input inputMode="numeric" value={vuelta} placeholder="Sin límite" onChange={(e) => setVuelta(e.target.value)} />
          <span className="suave pequeno">Entregar el equipo o volver del centro. Vacío: sin límite.</span></label>
      </fieldset>

      <section className="cob-bloque" aria-label="Qué cubre">
        <h3>Qué cubre</h3>
        <label className="campo">Piezas que cubre
          <select value={alcance} disabled={ocupado} onChange={(e) => setAlcance(e.target.value as Cobertura['alcance'])}>
            <option value="TODAS">Todas las piezas</option>
            <option value="FAMILIAS">Solo las de estas familias</option>
          </select></label>
        {alcance === 'FAMILIAS' && (
          <>
            {familias.length === 0 && <p className="suave">Todavía no hay familias de artículos: créalas antes en Datos → Familias de artículos.</p>}
            {cubre.map((f, i) => (
              <div key={f.clave} className="cob-fila">
                <SelectorFamilia familias={familias} valor={f.familia} vacio="Elige una familia…" etiqueta="Familia de artículos" nombre={`Familia de artículos ${i + 1}`} desactivado={ocupado}
                  alCambiar={(id) => setCubre(cambia(cubre, f.clave, { familia: id }))} />
                <SelectorFamilia familias={familias} valor={f.modelo} vacio="En todos los modelos" etiqueta="En qué modelos" nombre={`En qué modelos ${i + 1}`} desactivado={ocupado}
                  alCambiar={(id) => setCubre(cambia(cubre, f.clave, { modelo: id }))} />
                <button type="button" className="secundario" disabled={ocupado} aria-label={`Quitar familia ${i + 1}`} onClick={() => setCubre(cubre.filter((x) => x.clave !== f.clave))}>Quitar</button>
              </div>
            ))}
            <button type="button" className="secundario cob-anadir" disabled={ocupado || familias.length === 0} onClick={() => setCubre([...cubre, { clave: ++siguiente, familia: null, modelo: null }])}>Añadir familia</button>
            <p className="suave pequeno">Cada familia incluye las que cuelgan de ella. «En qué modelos» mira la familia que tenga puesta cada modelo de equipo.</p>
          </>
        )}
      </section>

      <section className="cob-bloque" aria-label="Qué no cubre">
        <h3>Qué no cubre, según la causa</h3>
        {fuera.map((f, i) => (
          <div key={f.clave} className="cob-fila">
            <SelectorFamilia familias={familias} valor={f.familia} vacio="Elige una familia…" etiqueta="Familia de artículos" nombre={`Familia que no cubre ${i + 1}`} desactivado={ocupado}
              alCambiar={(id) => setFuera(cambia(fuera, f.clave, { familia: id }))} />
            <label className="campo">Cuando la causa es
              <select aria-label={`Causa ${i + 1}`} value={f.causa} disabled={ocupado} onChange={(e) => setFuera(cambia(fuera, f.clave, { causa: e.target.value as Causa }))}>
                <option value="" disabled>Elige una causa…</option>
                {CAUSAS.map((c) => <option key={c} value={c}>{TEXTO_CAUSA[c]}</option>)}
              </select></label>
            <button type="button" className="secundario" disabled={ocupado} aria-label={`Quitar exclusión ${i + 1}`} onClick={() => setFuera(fuera.filter((x) => x.clave !== f.clave))}>Quitar</button>
          </div>
        ))}
        <button type="button" className="secundario cob-anadir" disabled={ocupado || familias.length === 0} onClick={() => setFuera([...fuera, { clave: ++siguiente, familia: null, causa: '' }])}>Añadir lo que no cubre</button>
        <label className="filtro-casilla"><input type="checkbox" checked={malUso} disabled={ocupado} onChange={(e) => setMalUso(e.target.checked)} /> Cubre también el mal uso evidente</label>
        <p className="suave pequeno">Sin marcar, lo que el técnico anote como «Mal uso evidente» lo revisa la oficina; en la duda se anota Desgaste y se cubre.</p>
      </section>

      <fieldset disabled={ocupado}>
        <label className="campo">Orden en la lista<input inputMode="numeric" value={orden} onChange={(e) => setOrden(e.target.value)} placeholder={actual ? undefined : 'Al final'} />
          <span className="suave pequeno">Los números más bajos salen antes.</span></label>
        {actual && <label className="filtro-casilla"><input type="checkbox" checked={activa} onChange={(e) => setActiva(e.target.checked)} /> Activa</label>}
      </fieldset>
      <p className="suave pequeno">Los trabajos ya abiertos conservan sus viajes incluidos. Lo que ya se haya anotado no cambia.</p>
      {desactiva && <p className="aviso-linea" role="status">Al guardar, deja de ofrecerse en los planes.{planes > 0 ? ` ${planes === 1 ? 'El plan que la tiene la conserva' : `Los ${planes} planes que la tienen la conservan`}.` : ''} Se puede volver a activar.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="ts-botones">
        <button type="submit" className={desactiva ? claseConfirmaPeligro : undefined} disabled={ocupado}>{ocupado ? 'Guardando…' : desactiva ? 'Guardar y desactivar' : 'Guardar'}</button>
        <button type="button" className="secundario" disabled={ocupado} onClick={alCancelar}>Cancelar</button>
      </div>
    </form>
  )
}
