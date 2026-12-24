// Datos → Artículos → Exportar (administración, 23/12/2026: «un exportador como respaldo por si edito algo»). [C-PC]
// Se lee de la base al momento y entero. Si algo falla no se descarga nada: un respaldo a medias engaña.
import { useEffect, useId, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { leerCatalogoEntero, type Articulo } from '../../lib/articulos'
import { descargarExcel, nombreRespaldo, tablaRespaldo } from '../../lib/articulosRespaldo'

type Estado = { tipo: 'nada' } | { tipo: 'leyendo' } | { tipo: 'hecho' | 'error'; texto: string }

/** Lee, monta el Excel y lo descarga. `elegir`: con qué se queda (los filtros puestos); sin él, todo el catálogo. */
function useExportar(cliente: SupabaseClient) {
  const [estado, setEstado] = useState<Estado>({ tipo: 'nada' })
  const enCurso = useRef(false)
  const exportar = async (elegir?: (l: Articulo[]) => Articulo[]) => {
    if (enCurso.current) return
    enCurso.current = true
    setEstado({ tipo: 'leyendo' })
    try {
      const excel = await import('../../lib/excel')
      const todos = (await leerCatalogoEntero(cliente)).sort((a, b) => (a.codigo < b.codigo ? -1 : 1))
      const lista = elegir ? elegir(todos) : todos
      if (!lista.length) throw new Error('no hay artículos que exportar')
      const { columnas, filas } = tablaRespaldo(lista)
      const nombre = nombreRespaldo(new Date(), !!elegir)
      descargarExcel(nombre, excel.escribirExcel('Artículos', columnas, filas))
      setEstado({ tipo: 'hecho', texto: `Descargado ${nombre} con ${lista.length.toLocaleString('es-ES')} ${lista.length === 1 ? 'artículo' : 'artículos'}.` })
    } catch (e) {
      setEstado({ tipo: 'error', texto: `No se ha descargado nada, para no dejarte un fichero a medias: ${(e as Error).message}. Vuelve a intentarlo.` })
    } finally { enCurso.current = false }
  }
  return { estado, exportar }
}

const Mensaje = ({ estado }: { estado: Estado }) => (
  <div className="art-mensaje" aria-live="polite">
    {estado.tipo === 'leyendo' && <p className="suave">Leyendo el catálogo…</p>}
    {estado.tipo === 'hecho' && <p className="art-hecho">{estado.texto}</p>}
    {estado.tipo === 'error' && <p className="error" role="alert">{estado.texto}</p>}
  </div>
)

/** Botón suelto con el respaldo entero (en la pantalla de importar). */
export function BotonRespaldo({ cliente, texto }: { cliente: SupabaseClient; texto: string }) {
  const { estado, exportar } = useExportar(cliente)
  return (
    <>
      <button type="button" className="secundario" disabled={estado.tipo === 'leyendo'} onClick={() => void exportar()}>{texto}</button>
      <Mensaje estado={estado} />
    </>
  )
}

/** «Exportar» con sus dos opciones. `filtrar` es la búsqueda y los filtros de la lista, para aplicarlos a lo recién leído. */
export function ExportarArticulos({ cliente, total, viendo, filtrar }: {
  cliente: SupabaseClient; total: number; viendo: number; filtrar: (l: Articulo[]) => Articulo[]
}) {
  const [abierto, setAbierto] = useState(false)
  const { estado, exportar } = useExportar(cliente)
  const id = useId()
  const caja = useRef<HTMLDivElement>(null)
  const boton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!abierto) return
    const fuera = (e: PointerEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false) }
    document.addEventListener('pointerdown', fuera)
    return () => document.removeEventListener('pointerdown', fuera)
  }, [abierto])
  const leyendo = estado.tipo === 'leyendo'
  return (
    <div className="art-exportar" ref={caja} onKeyDown={(e) => { if (e.key === 'Escape' && abierto) { setAbierto(false); boton.current?.focus() } }}>
      <button ref={boton} type="button" className="secundario" aria-expanded={abierto} aria-controls={id} onClick={() => setAbierto(!abierto)}>Exportar</button>
      <div id={id} className="art-exportar-panel" role="group" aria-label="Exportar a Excel" hidden={!abierto}>
        <button type="button" className="secundario" disabled={leyendo} onClick={() => void exportar()}>
          <strong>Todo el catálogo (respaldo)</strong>
          <span>{total.toLocaleString('es-ES')} {total === 1 ? 'artículo' : 'artículos'}, también los no vigentes</span>
        </button>
        <button type="button" className="secundario" disabled={leyendo || viendo === 0} onClick={() => void exportar(filtrar)}>
          <strong>Lo que estoy viendo (con los filtros)</strong>
          <span>{viendo.toLocaleString('es-ES')} {viendo === 1 ? 'artículo' : 'artículos'}</span>
        </button>
        <p className="suave pequeno">Es un Excel con todos los campos. Para recuperar algo, se vuelve a cargar en «Importar de Líder»: solo se guarda lo que haya
          cambiado, y una celda en blanco no borra el dato que haya hoy.</p>
        <Mensaje estado={estado} />
      </div>
    </div>
  )
}
