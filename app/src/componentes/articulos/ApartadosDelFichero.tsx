// Datos → Artículos → Importar: las familias (o los grupos/modelos) del fichero que no existen (administración, 24/12/2026). Se enseñan, se
// puede decir de quién cuelga cada una y solo se crean si se confirma. Aquí no se guarda nada: lo hace ImportarArticulos. [C-PC]
import { useId } from 'react'
import { TEXTO, parecidas, type Apartado, type ApartadoNuevo, type Que } from '../../lib/clasificacionArticulos'
import { OpcionesFamilias } from './FormApartado'

export function ApartadosDelFichero({ que, nuevas, lista, familias, problemas, confirmadas, ocupado, alCambiar, alConfirmar }: {
  que: Que; nuevas: ApartadoNuevo[]
  /** Lo que ya hay de lo mismo. */
  lista: Apartado[]
  familias: Apartado[]; problemas: Map<string, string>; confirmadas: boolean; ocupado: boolean
  alCambiar: (clave: string, c: { nombre?: string; padre?: string }) => void; alConfirmar: (si: boolean) => void
}) {
  const id = useId(), t = TEXTO[que]
  const crear = nuevas.filter((x) => !x.completa).length, completar = nuevas.length - crear
  const accion = [crear && `crear ${crear} ${crear === 1 ? t.uno : t.varios}`, completar && (completar === 1 ? 'poner el código a 1' : `poner el código a ${completar}`)].filter(Boolean).join(' y ')
  return (
    <section className="fam-fichero" aria-labelledby={id}>
      <h3 id={id}>{crear === 0 ? `${completar === 1 ? `1 ${t.uno}` : `${completar} ${t.varios}`} sin código` : crear === 1 ? `El fichero trae 1 ${t.uno} que no existe` : `El fichero trae ${crear} ${t.varios} que no existen`}</h3>
      <p className="suave">{que === 'familia' ? 'Revísalas y confírmalas: si no, no se crean' : 'Revísalos y confírmalos: si no, no se crean'} ni se importa nada. Para importar sin {t.uno}, pon «No viene» en sus dos columnas, en «Columnas del fichero».</p>
      <ul>
        {nuevas.map((x, i) => {
          const casi = x.completa ? [] : parecidas(x.nombre, lista)
          const problema = problemas.get(x.clave)
          const como = x.nombre || x.codigo || ''
          return (
            <li key={x.clave}>
              <p className="fam-fichero-cab">
                {x.codigo && <span className="art-codigo">{x.codigo}</span>}
                <strong>{x.completa ? x.completa.nombre : x.nombre || 'Sin nombre en el fichero'}</strong>
                <span className="suave pequeno">{x.cuantos === 1 ? '1 artículo' : `${x.cuantos.toLocaleString('es-ES')} artículos`}</span>
              </p>
              {x.completa ? <p>Ya {que === 'familia' ? 'la' : 'lo'} tienes, sin código: se le pondrá el {x.codigo}.</p> : (
                <div className="fam-campos">
                  {!x.fijo && (
                    <label className="campo">Nombre<input value={x.nombre} maxLength={120} disabled={ocupado} aria-label={`Nombre ${que === 'familia' ? 'de la familia' : 'del grupo/modelo'} ${x.codigo}`} onChange={(e) => alCambiar(x.clave, { nombre: e.target.value })} /></label>
                  )}
                  <label className="campo">{t.de}
                    <select value={x.padre} disabled={ocupado} aria-label={`${que === 'familia' ? 'De quién cuelga' : 'Familia de'} ${como}`} onChange={(e) => alCambiar(x.clave, { padre: e.target.value })}>
                      <option value="">{t.ninguno}</option>
                      {que === 'familia' && nuevas.slice(0, i).filter((y) => !y.completa).map((y) => <option key={y.clave} value={y.clave}>{y.nombre || y.codigo}{y.codigo && y.nombre ? ` (${y.codigo})` : ''} · nueva</option>)}
                      <OpcionesFamilias familias={familias} />
                    </select>
                  </label>
                </div>
              )}
              {casi.length > 0 && <p className="fam-parecida">Se parece mucho a {casi.map((f) => `«${f.nombre}»${f.codigo ? ` (${f.codigo})` : ''}${f.activo ? '' : `, ${t.desactivado}`}`).join(', ')}. Si es {t.mismo}, corrige el fichero.</p>}
              {problema && <p className="error" role="alert">{problema}</p>}
            </li>
          )
        })}
      </ul>
      <label className="filtro-casilla fam-si"><input type="checkbox" checked={confirmadas} disabled={ocupado} onChange={(e) => alConfirmar(e.target.checked)} /> Sí, {accion} al importar</label>
    </section>
  )
}
