// Familias y grupos/modelos de artículos: crear uno o cambiarlo (administración, 24/12/2026). Se usa en sus dos pantallas de Datos
// y, para confirmar uno nuevo sin salir de él, dentro del formulario del artículo: por eso es un grupo y no un <form>. [C-PC]
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../../lib/sesion'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../../lib/escritura'
import { TEXTO, arbolApartados, guardarApartado, limpiarNombre, normalizarNombre, parecidas, repetidaEn, type Apartado, type ApartadoEntrada, type Que } from '../../lib/clasificacionArticulos'
import { FilaFicha } from '../ficha/PiezasFicha'

/** Las opciones de «Cuelga de»: el árbol entero, con su ruta. */
export function OpcionesFamilias({ familias, sin, ademas }: {
  familias: Apartado[]
  /** Las que no se pueden elegir (ella misma y las que cuelgan de ella). */
  sin?: Set<number>
  /** Una desactivada que se enseña porque es la que tiene. */
  ademas?: number | null
}) {
  const arbol = useMemo(() => arbolApartados(familias), [familias])
  return arbol.enOrden.filter(({ f }) => (f.activo || f.id === ademas) && !sin?.has(f.id)).map(({ f }) => (
    <option key={f.id} value={f.id}>{arbol.ruta(f)}{f.codigo ? ` (${f.codigo})` : ''}{f.activo ? '' : ' · desactivada'}</option>
  ))
}

export function FormApartado({ que, cliente, perfil, lista, familias, actual = null, nombreInicial = '', confirmar = false, alTerminar, alCancelar }: {
  que: Que; cliente: SupabaseClient; perfil: Perfil
  /** Las que ya hay de lo mismo, para no repetir. */
  lista: Apartado[]
  /** Para «Cuelga de» (familia) o «Familia» (grupo). */
  familias: Apartado[]
  /** Lo que se cambia; sin ello, se crea. */
  actual?: Apartado | null
  nombreInicial?: string
  /** Es la confirmación de lo que se ha escrito en un artículo y no existe. */
  confirmar?: boolean
  alTerminar: (f: Apartado) => void; alCancelar: () => void
}) {
  const t = TEXTO[que], enlace = que === 'familia' ? 'familia_padre_id' : 'familia_id'
  const [nombre, setNombre] = useState(actual?.nombre ?? limpiarNombre(nombreInicial))
  const [codigo, setCodigo] = useState(actual?.codigo ?? '')
  const [padre, setPadre] = useState(actual?.[enlace] ?? null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  const titulo = useRef<HTMLHeadingElement>(null)
  const id = useId()
  useEffect(() => { titulo.current?.focus() }, [])

  const arbol = useMemo(() => arbolApartados(lista), [lista])
  const sin = useMemo(() => (actual && que === 'familia' ? arbol.debajo(actual.id).add(actual.id) : undefined), [arbol, actual, que])
  const nom = limpiarNombre(nombre), cod = codigo.trim() || null
  const deCodigo = cod ? lista.find((f) => f.codigo === cod && f.id !== actual?.id) : undefined
  const igual = nom && (actual?.activo ?? true) ? repetidaEn(lista, nom, que === 'familia' ? padre : null, actual?.id) : undefined
  const seParece = useMemo(() => (actual && normalizarNombre(actual.nombre) === normalizarNombre(nom) ? []
    : parecidas(nom, lista).filter((f) => f.id !== actual?.id && f.id !== igual?.id)), [nom, lista, actual, igual])
  const cambios: ApartadoEntrada = actual ? {
    ...(nom !== actual.nombre && { nombre: nom }), ...(cod !== actual.codigo && { codigo: cod }), ...(padre !== (actual[enlace] ?? null) && { [enlace]: padre }),
  } : { nombre: nom, codigo: cod, [enlace]: padre }
  const mal = !nom || !!igual || !!deCodigo || (!!actual && Object.keys(cambios).length === 0)
  const deDonde = (f: Apartado) => `«${arbol.ruta(f)}»${f.codigo ? ` (${f.codigo})` : ''}${f.activo ? '' : `, ${t.desactivado}`}`

  async function guardar() {
    if (mal || ocupado) return
    const datos: ApartadoEntrada = actual ? { id: actual.id, ...cambios } : cambios
    setOcupado(true); setError(null)
    const r = await guardarApartado(cliente, perfil.id, que, clave.current.para(JSON.stringify(datos)), datos)
    setOcupado(false)
    if (!r.error) {
      clave.current.olvidar()
      alTerminar({ id: actual?.id ?? Number(r.data), nombre: nom, codigo: cod, familia_padre_id: null, [enlace]: padre, activo: actual?.activo ?? true, articulos: actual?.articulos ?? 0 })
      return
    }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  return (
    <div className={confirmar ? 'fam-confirmar' : 'fv-tarjeta fam-form'} role="group" aria-labelledby={`${id}-t`}
      onKeyDown={(e) => {
        // Está dentro del formulario del artículo: Intro guarda la familia, no el artículo.
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) { e.preventDefault(); void guardar() }
        if (e.key === 'Escape' && !ocupado) { e.stopPropagation(); alCancelar() }
      }}>
      <h2 id={`${id}-t`} ref={titulo} tabIndex={-1}>{actual ? `Cambiar «${actual.nombre}»` : confirmar ? `Vas a crear ${t.un} ${t.uno} ${t.nuevo}` : `${que === 'familia' ? 'Nueva' : 'Nuevo'} ${t.uno}`}</h2>
      {confirmar && <p className="suave">Quedará en la lista para todos los artículos. Revísal{t.un === 'una' ? 'a' : 'o'} antes de crearl{t.un === 'una' ? 'a' : 'o'}.</p>}
      <div className="fam-campos">
        <label className="campo">Nombre {que === 'familia' ? 'de la familia' : 'del grupo/modelo'} *<input value={nombre} maxLength={120} disabled={ocupado} onChange={(e) => setNombre(e.target.value)} /></label>
        <label className="campo">Código {que === 'familia' ? 'de la familia' : 'del grupo/modelo'} (si lo tiene)
          <input value={codigo} maxLength={40} disabled={ocupado} spellCheck={false} autoComplete="off" onChange={(e) => setCodigo(e.target.value)} />
        </label>
        <label className="campo">{que === 'familia' ? t.de : 'Es de la familia (opcional)'}
          <select value={padre ?? ''} disabled={ocupado} onChange={(e) => setPadre(e.target.value ? Number(e.target.value) : null)}>
            <option value="">{t.ninguno}</option>
            <OpcionesFamilias familias={familias} sin={sin} ademas={actual?.[enlace]} />
          </select>
        </label>
      </div>
      {deCodigo && <p className="error" role="alert">El código {cod} ya es de {deDonde(deCodigo)}.</p>}
      {igual && <p className="error" role="alert">{t.Ya} {deDonde(igual)}{que === 'familia' ? ' en ese mismo sitio' : ''}.</p>}
      {seParece.length > 0 && <FilaFicha tono="aviso" rol="status">Se parece mucho a {seParece.map(deDonde).join(', ')}. Comprueba que no sea {t.mismo}.</FilaFicha>}
      {actual && actual.articulos > 0 && Object.keys(cambios).length > 0 && (
        <p className="suave">{actual.articulos === 1 ? 'Su artículo enseñará' : `Sus ${actual.articulos.toLocaleString('es-ES')} artículos enseñarán`} el cambio.</p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="art-acciones">
        <button type="button" disabled={ocupado || mal} onClick={() => void guardar()}>
          {ocupado ? 'Guardando…' : actual ? 'Guardar cambios' : confirmar && nom ? `Sí, crear «${nom}»` : `Crear ${t.uno}`}
        </button>
        <button type="button" className="secundario" disabled={ocupado} onClick={alCancelar}>{confirmar ? (que === 'familia' ? 'No crearla' : 'No crearlo') : 'Cancelar'}</button>
      </div>
    </div>
  )
}
