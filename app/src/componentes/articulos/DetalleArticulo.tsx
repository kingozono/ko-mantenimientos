// Datos → Artículos: todo lo de un artículo, debajo de su fila (23/12/2026). Solo lectura; «Editar», solo si es de alta a mano; de uno de
// Líder, «Cambiar familia o grupo» (24/12/2026). [C-PC]
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { euros, leerModelosConPieza, type Articulo, type ModeloConPieza } from '../../lib/articulos'

const momento = (t: string | null | undefined) =>
  t ? new Date(t).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null

export function DetalleArticulo({ cliente, a, alEditar }: { cliente: SupabaseClient; a: Articulo; alEditar: () => void }) {
  const [modelos, setModelos] = useState<ModeloConPieza[] | null | 'error' | undefined>(undefined)
  useEffect(() => {
    let vivo = true
    leerModelosConPieza(cliente, a.id).then((m) => { if (vivo) setModelos(m) }).catch(() => { if (vivo) setModelos('error') })
    return () => { vivo = false }
  }, [cliente, a.id])

  const manual = a.origen === 'MANUAL'
  const conGrupos = a.grupo_id !== undefined // la base ya tiene familias y grupos
  const datos: [string, ReactNode][] = [
    ['Código', a.codigo],
    ['Precio de venta', a.pvp_centimos == null ? 'Sin precio' : euros(a.pvp_centimos)],
    ['IVA', a.iva_porcentaje == null ? 'Sin indicar' : `${String(a.iva_porcentaje).replace('.', ',')} %`],
    ['Unidad', a.unidad ?? 'Sin indicar'],
    ['Tipo', a.es_servicio == null ? 'Sin clasificar' : a.es_servicio ? 'Servicio' : 'Producto'],
    ['Familia', [a.familia_nombre, a.familia_codigo && (a.familia_nombre ? `(${a.familia_codigo})` : a.familia_codigo)].filter(Boolean).join(' ') || 'Sin familia'],
    ...(a.grupo_id === undefined ? [] : [['Grupo/modelo', a.grupo_nombre ? `${a.grupo_nombre}${a.grupo_codigo ? ` (${a.grupo_codigo})` : ''}` : 'Sin grupo'] as [string, ReactNode]]),
    ['Vigente', a.vigente ? 'Sí' : 'No'],
    ['De dónde viene', manual ? 'Dado de alta a mano' : 'Líder'],
    ['Última importación', momento(a.importado_en) ?? 'Nunca ha llegado de Líder'],
    ['Alta en la app', momento(a.creado_en) ?? '—'],
    ['Último cambio', momento(a.actualizado_en) ?? '—'],
  ]
  return (
    <div className="art-detalle">
      <dl>{datos.map(([t, v]) => <div key={t}><dt>{t}</dt><dd>{v}</dd></div>)}</dl>
      {modelos !== null && (
        <p className="art-modelos">
          <strong>Modelos que llevan esta pieza: </strong>
          {modelos === undefined ? <span className="suave">mirando…</span>
            : modelos === 'error' ? <span className="nodo-error">no se ha podido leer.</span>
            : modelos.length === 0 ? <span className="suave">ninguno.</span>
            : modelos.map((m, i) => <span key={m.id}>{i > 0 && ', '}<Link to={`/datos/modelos_equipos/${m.id}`}>{m.nombre}</Link>{m.cantidad > 1 && ` (${m.cantidad})`}</span>)}
        </p>
      )}
      <div className="art-detalle-pie">
        <p className="suave">{manual
          ? 'Pendiente de Líder: cuando se dé de alta allí con este mismo código y se importe, pasará a ser de Líder.'
          : `Es de Líder: si algo está mal, se corrige en Líder y se vuelve a importar.${conGrupos ? ' La familia y el grupo se ponen aquí.' : ''}`}</p>
        {(manual || conGrupos) && <button type="button" className="secundario" onClick={alEditar}>{manual ? 'Editar' : 'Cambiar familia o grupo'}</button>}
      </div>
    </div>
  )
}
