// Artículo → Familia y Grupo/modelo: desplegable con lo que existe, buscando al escribir (patrón «combobox» de ARIA). Si lo escrito
// no existe, ofrece crearlo; crearlo se confirma aparte (FormApartado). [C-PC]
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { TEXTO, arbolApartados, limpiarNombre, normalizarNombre, type Apartado, type Que } from '../../lib/clasificacionArticulos'

export type Elegido = { id: number | null; texto: string }

/** Está escrito algo que todavía no es ninguna familia (o ningún grupo). */
export const sinElegir = (v: Elegido) => v.id == null && v.texto.trim() !== ''

export function SelectorApartado({ que, lista: todas, familias, valor, alCambiar, alCrear, entrada, creando }: {
  que: Que
  /** Entre lo que se elige. */
  lista: Apartado[]
  familias: Apartado[]; valor: Elegido; alCambiar: (v: Elegido) => void
  alCrear: (nombre: string) => void; entrada: RefObject<HTMLInputElement | null>
  /** La confirmación está abierta: el botón de crear no se repite. */
  creando: boolean
}) {
  const id = useId(), t = TEXTO[que]
  const [abierto, setAbierto] = useState(false)
  const [marcada, setMarcada] = useState(-1)
  const lista = useRef<HTMLUListElement>(null)
  const arbol = useMemo(() => arbolApartados(todas), [todas])
  const deFamilias = useMemo(() => arbolApartados(familias), [familias])
  /** De una familia, de quién cuelga; de un grupo, su familia. */
  const encima = (f: Apartado) => { const g = f.familia_id == null ? undefined : deFamilias.porId.get(f.familia_id); return que === 'familia' ? arbol.encima(f) : g ? deFamilias.ruta(g) : '' }
  const elegida = valor.id == null ? undefined : arbol.porId.get(valor.id)
  const texto = limpiarNombre(valor.texto)

  // Con una ya elegida se enseñan todas, para poder cambiarla sin borrar antes.
  const opciones = useMemo(() => {
    const palabras = valor.id == null ? normalizarNombre(valor.texto).split(' ').filter(Boolean) : []
    return arbol.enOrden.map((x) => x.f).filter((f) => {
      if (!f.activo) return false
      const donde = normalizarNombre(`${f.codigo ?? ''} ${arbol.ruta(f)}`)
      return palabras.every((p) => donde.includes(p))
    })
  }, [arbol, valor])
  const iguales = useMemo(() => (texto ? todas.filter((f) => normalizarNombre(f.nombre) === normalizarNombre(texto) || f.codigo === texto) : []), [todas, texto])
  const activas = iguales.filter((f) => f.activo)

  useEffect(() => { if (abierto && marcada >= 0) lista.current?.children[marcada]?.scrollIntoView?.({ block: 'nearest' }) }, [abierto, marcada])

  const elegir = (f: Apartado) => { alCambiar({ id: f.id, texto: f.nombre }); setAbierto(false); setMarcada(-1) }
  const cerrar = () => {
    setAbierto(false); setMarcada(-1)
    // Escrita entera y sin duda: queda elegida.
    if (valor.id == null && activas.length === 1) elegir(activas[0])
  }
  const tecla = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!abierto) { setAbierto(true); setMarcada(e.key === 'ArrowDown' ? 0 : opciones.length - 1); return }
      if (opciones.length) setMarcada((marcada + (e.key === 'ArrowDown' ? 1 : marcada < 0 ? 0 : -1) + opciones.length) % opciones.length)
    } else if (e.key === 'Enter' && abierto) {
      e.preventDefault() // elige o cierra la lista; no guarda el artículo
      if (opciones[marcada]) elegir(opciones[marcada]); else cerrar()
    } else if (e.key === 'Escape' && abierto) { e.preventDefault(); setAbierto(false); setMarcada(-1) }
  }

  const crear = !creando && texto && !elegida && iguales.length === 0 && (
    <button type="button" className="secundario fam-crear" onClick={() => { setAbierto(false); alCrear(texto) }}>Crear {t.uno} «{texto}»</button>
  )

  return (
    <div className="fam-selector" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) cerrar() }}>
      <div className="campo">
        <label htmlFor={id}>{t.Uno}</label>
        <div className="fam-caja">
          <input ref={entrada} id={id} role="combobox" aria-expanded={abierto} aria-controls={`${id}-l`} aria-autocomplete="list" autoComplete="off" spellCheck={false}
            aria-activedescendant={abierto && marcada >= 0 ? `${id}-${marcada}` : undefined} aria-describedby={`${id}-d`}
            value={valor.texto} placeholder={t.sin} onKeyDown={tecla} onClick={() => setAbierto(true)}
            onChange={(e) => { alCambiar({ id: null, texto: e.target.value }); setAbierto(true); setMarcada(-1) }} />
          <button type="button" className="fam-abrir" tabIndex={-1} aria-label={`Ver ${que === 'familia' ? 'las' : 'los'} ${t.varios}`} onMouseDown={(e) => e.preventDefault()}
            onClick={() => { setAbierto(!abierto); entrada.current?.focus() }}><span aria-hidden="true">▾</span></button>
          {/* «Crear…» va también dentro: abierta, la lista taparía el botón de debajo. */}
          <div className="fam-panel" hidden={!abierto || opciones.length === 0}>
            <ul id={`${id}-l`} ref={lista} role="listbox" aria-label={`${t.Uno}: opciones`} className="fam-lista">
              {opciones.map((f, i) => (
                <li key={f.id} id={`${id}-${i}`} role="option" aria-selected={f.id === valor.id} className={i === marcada ? 'marcada' : undefined}
                  onMouseDown={(e) => e.preventDefault()} onClick={() => elegir(f)}>
                  <span>{f.nombre}</span>
                  <span className="suave pequeno">{[f.codigo, encima(f)].filter(Boolean).join(' · ')}</span>
                </li>
              ))}
            </ul>
            {crear}
          </div>
        </div>
      </div>
      <div id={`${id}-d`} className="fam-nota" aria-live="polite">
        {elegida ? <p className="suave pequeno">{[elegida.codigo && `Código ${elegida.codigo}`, encima(elegida) && `${que === 'familia' ? 'Cuelga de' : 'Familia del grupo:'} ${encima(elegida)}`, !elegida.activo && `Está ${t.desactivado}`].filter(Boolean).join(' · ')}</p>
          : !texto ? todas.length === 0 && <p className="suave pequeno">Todavía no hay {t.varios}: escribe {t.un} para crear{que === 'familia' ? 'la' : 'lo'}.</p>
          : activas.length > 1 ? <p className="pequeno">Hay {activas.length} que se llaman así: elíge{que === 'familia' ? 'la' : 'lo'} en la lista.</p>
          : activas.length === 1 ? null
          : iguales.length > 0 ? <p className="pequeno">«{iguales[0].nombre}» existe, pero está {t.desactivado}. Se activa en Datos → {t.pestana}.</p>
          : <p className="pequeno">«{texto}» no existe todavía.{opciones.length > 0 && ` ${opciones.length === 1 ? 'Hay 1 que lo contiene' : `Hay ${opciones.length} que lo contienen`}: mira la lista.`}</p>}
      </div>
      {(!abierto || opciones.length === 0) && crear}
    </div>
  )
}
