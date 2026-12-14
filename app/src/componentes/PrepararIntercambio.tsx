import { useId, useState } from 'react'
import { modeloDe, normalizar, type Modelo } from '../lib/recogida'
import { serieAEnviar, textoSerie } from '../lib/pegatina'
import { CampoSerie } from './CampoSerie'

export type Repuesto = { modelo: string; serie: string }
export function leerPreparados(clave: string): Repuesto[] {
  try {
    const lista = JSON.parse(sessionStorage.getItem(clave) ?? '[]')
    return Array.isArray(lista) ? lista.filter(r => typeof r?.modelo === 'string' && typeof r.serie === 'string') : []
  } catch { return [] }
}

export function PrepararIntercambio({ modelos, lista, guardar }: {
  modelos: Modelo[]; lista: Repuesto[]; guardar: (s: Repuesto[]) => void
}) {
  const id = useId()
  const [modelo, ponerModelo] = useState('')
  const [serie, ponerSerie] = useState('')
  const [pegatina, marcar] = useState(false)
  const r = serieAEnviar(serie, pegatina)
  const valor = 'valor' in r ? r.valor : ''
  const repetido = !!valor && lista.some(x => normalizar(x.serie) === normalizar(valor))
  const valido = normalizar(modelo) && normalizar(valor) && !repetido
  return <details className="bloque">
    <summary>Preparar intercambio · {lista.length} en borrador</summary>
    <p>Antes de salir, anota los equipos para este trabajo. Solo se guardan en esta pestaña durante el día. No se asignan al cliente hasta confirmar el intercambio.</p>
    {lista.map(x => <p key={x.serie}>{x.modelo} · {textoSerie(x.serie)}{' '}
      <button type="button" className="secundario" onClick={() => guardar(lista.filter(y => y !== x))}>Quitar {x.serie}</button></p>)}
    <form aria-label="Preparar equipo de intercambio" onSubmit={e => {
      e.preventDefault()
      if (!valido) return
      guardar([...lista, { modelo: modeloDe(modelos, modelo)?.nombre ?? modelo.trim(), serie: valor }])
      ponerModelo(''); ponerSerie(''); marcar(false)
    }}>
      <label className="campo">Modelo de repuesto<input list={id} value={modelo} onChange={e => ponerModelo(e.target.value)} /></label>
      <datalist id={id}>{modelos.map(m => <option key={m.id} value={m.nombre} />)}</datalist>
      <CampoSerie etiqueta="Serie de repuesto" serie={serie} alCambiarSerie={ponerSerie} pegatina={pegatina} alCambiarPegatina={marcar} />
      {repetido && <p role="alert">Ya has preparado esta serie.</p>}
      <button className="secundario" disabled={!valido}>Añadir al borrador</button>
    </form>
  </details>
}
