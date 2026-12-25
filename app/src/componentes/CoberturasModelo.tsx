// Ficha del modelo → la familia del modelo y, por pieza, lo que cubre cada cobertura (24/12/2026). Lo calcula la base: aquí se enseña de
// dónde sale (de la regla o puesto a mano) y administración pone o quita la excepción. [C-PC]
import { useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { guardarFamiliaModelo, leerFamiliaModelo, textoCausas, type CalculoPieza } from '../lib/coberturas'
import { arbolApartados, leerApartados, type Apartado } from '../lib/clasificacionArticulos'
import type { CoberturaElegible, Pieza } from '../lib/articulos'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { SelectorFamilia } from './SelectorFamilia'
import { Insignia } from './ui/Piezas'

const siNo = (b: boolean) => (b ? 'Sí' : 'No')

export function CoberturasPieza({ nombre, pieza, coberturas, calculo, admin, alCambiar }: {
  nombre: string; pieza: Pieza; coberturas: CoberturaElegible[]; calculo: CalculoPieza[]; admin: boolean; alCambiar: (excepciones: Record<string, boolean>) => void
}) {
  const excepciones = pieza.excepciones ?? {}
  // Las desactivadas solo si esta pieza tiene algo puesto a mano en ellas.
  const visibles = coberturas.filter((c) => c.activa !== false || c.codigo in excepciones)
  return (
    <span className="cob-pieza">
      {visibles.map((c) => {
        const q = calculo.find((x) => x.cobertura === c.codigo)
        const aMano = c.codigo in excepciones
        // El mal uso que no incluye la cobertura entera se dice una vez arriba, no en cada pieza.
        const fuera = (q?.causas_fuera ?? []).filter((x) => x !== 'MAL_USO' || c.cubre_mal_uso !== false)
        const cubre = aMano ? excepciones[c.codigo] : q?.regla
        return (
          <span key={c.codigo} className="cob-celda">
            <span className="cob-nombre">{c.nombre}</span>
            {admin ? (
              <select aria-label={`${c.nombre}: ${nombre}`} value={aMano ? (excepciones[c.codigo] ? 'si' : 'no') : ''}
                onChange={(e) => { const { [c.codigo]: _, ...resto } = excepciones; alCambiar(e.target.value ? { ...resto, [c.codigo]: e.target.value === 'si' } : resto) }}>
                <option value="">{q ? `${siNo(q.regla)}, por la regla` : 'Por la regla'}</option>
                <option value="si">Sí, a mano</option>
                <option value="no">No, a mano</option>
              </select>
            ) : (
              <span className="cob-valor">{cubre === undefined ? '—' : siNo(cubre)} {aMano ? <Insignia tono="aviso">A mano</Insignia> : <span className="suave pequeno">por la regla</span>}</span>
            )}
            {admin && aMano && q && <span className="suave pequeno">La regla dice: {siNo(q.regla).toLowerCase()}</span>}
            {cubre && fuera.length > 0 && <span className="suave pequeno">Salvo {textoCausas(fuera)}</span>}
          </span>
        )
      })}
    </span>
  )
}

/** Con ella, una cobertura puede cubrir más piezas en unos modelos que en otros. */
export function FamiliaModelo({ cliente, usuarioId, modeloId, admin, bloqueado, alGuardar }: {
  cliente: SupabaseClient; usuarioId: string; modeloId: number; admin: boolean
  /** Hay cambios en las piezas sin guardar: guardar la familia vuelve a leerlas y se perderían. */
  bloqueado: boolean; alGuardar: () => void
}) {
  const [familias, setFamilias] = useState<Apartado[] | null>(null)
  const [actual, setActual] = useState<number | null>(null)
  const [elegida, setElegida] = useState<number | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  useEffect(() => {
    let vivo = true
    Promise.all([leerApartados(cliente), leerFamiliaModelo(cliente, modeloId)])
      .then(([a, f]) => { if (vivo && a && f !== undefined) { setFamilias(a.familia); setActual(f); setElegida(f) } })
      .catch((e: Error) => { if (vivo) setError(`No se ha podido leer la familia: ${e.message}`) })
    return () => { vivo = false }
  }, [cliente, modeloId])
  if (error && !familias) return <p className="error pequeno" role="alert">{error}</p>
  if (!familias) return null
  const arbol = arbolApartados(familias), puesta = actual == null ? undefined : arbol.porId.get(actual)
  if (!admin) return <p className="pequeno">Familia del modelo: <strong>{puesta ? arbol.ruta(puesta) : 'sin familia'}</strong></p>

  async function guardar() {
    setOcupado(true); setError(null)
    const r = await guardarFamiliaModelo(cliente, usuarioId, clave.current.para(String(elegida)), modeloId, elegida)
    setOcupado(false)
    if (!r.error) { clave.current.olvidar(); setActual(elegida); alGuardar(); return }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }
  return (
    <div className="cob-familia">
      <SelectorFamilia familias={familias} valor={elegida} vacio="Sin familia" etiqueta="Familia del modelo" desactivado={ocupado} alCambiar={setElegida} />
      <button type="button" className="boton secundario" disabled={ocupado || bloqueado || elegida === actual} title={bloqueado ? 'Guarda antes las piezas' : undefined}
        onClick={() => void guardar()}>{ocupado ? 'Guardando…' : 'Guardar familia'}</button>
      <p className="suave pequeno">Sirve para que una cobertura cubra más piezas en unos modelos que en otros.</p>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
