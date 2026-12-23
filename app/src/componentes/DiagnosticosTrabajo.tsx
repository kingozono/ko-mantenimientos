// Diagnóstico de cada equipo en la ficha del trabajo (encargo 3 del móvil V1.2, 23/12/2026). Solo lectura: la oficina lo usa
// para preparar el presupuesto valorado (el presupuesto se hace en la oficina, no en el móvil). Lo escribe el técnico desde el
// Taller. Si la base aún no tiene diagnósticos, no se enseña nada; si no se pueden leer, se dice. Repositorio público: sin datos.
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { leerDiagnosticosTrabajo, textoHoras, TEXTO_DIAGNOSTICADO, type Diagnostico } from '../lib/diagnostico'
import { enlaceFoto } from '../lib/fotosEquipo'
import { nombreFila } from '../lib/taller'
import { fechaHora } from '../lib/ficha'
import { Insignia } from './ui/Piezas'

type Extra = { equipo: Map<number, string>; autor: Map<string, string>; fotos: Map<number, string[]> }
type Carga = { tipo: 'cargando' } | { tipo: 'sin_tabla' } | { tipo: 'error'; mensaje: string } | { tipo: 'ok'; lista: Diagnostico[]; extra: Extra }

async function leerExtra(cliente: SupabaseClient, lista: Diagnostico[]): Promise<Extra> {
  const filas = [...new Set(lista.map((d) => d.trabajo_equipo_id))]
  const autores = [...new Set(lista.map((d) => d.autor))]
  const extra: Extra = { equipo: new Map(), autor: new Map(), fotos: new Map() }
  if (filas.length === 0) return extra
  // Lo que no se pueda leer se queda sin nombre o sin fotos: el diagnóstico se enseña igual.
  const [te, us, fo] = await Promise.all([
    cliente.from('trabajo_equipos').select('id, equipo_id, cantidad, equipos!trabajo_equipos_equipo_id_fkey(modelo, numero_serie)').in('id', filas),
    cliente.from('usuarios').select('id, nombre').in('id', autores),
    cliente.from('fotos').select('id, ruta_storage, registro_id').eq('tabla', 'trabajo_equipos').in('registro_id', filas).eq('estado_envio', 'ENVIADA').order('id'),
  ])
  for (const f of (te.data ?? []) as unknown as { id: number; equipo_id: number | null; cantidad: number; equipos: { modelo: string | null; numero_serie: string | null } | null }[]) {
    extra.equipo.set(Number(f.id), nombreFila({ equipo_id: f.equipo_id, cantidad: f.cantidad, modelo: f.equipos?.modelo ?? null, numero_serie: f.equipos?.numero_serie ?? null }))
  }
  for (const u of (us.data ?? []) as { id: string; nombre: string }[]) extra.autor.set(u.id, u.nombre)
  for (const f of (fo.data ?? []) as { ruta_storage: string; registro_id: number }[]) {
    const k = Number(f.registro_id)
    extra.fotos.set(k, [...(extra.fotos.get(k) ?? []), f.ruta_storage])
  }
  return extra
}

export function DiagnosticosTrabajo({ cliente, trabajoId }: { cliente: SupabaseClient; trabajoId: number }) {
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' })
  const [errorFoto, setErrorFoto] = useState<string | null>(null)
  const [vista, setVista] = useState<{ ruta: string; url: string } | null>(null)
  useEffect(() => {
    let vivo = true
    setCarga({ tipo: 'cargando' })
    leerDiagnosticosTrabajo(cliente, trabajoId)
      .then(async (lista) => {
        if (!vivo) return
        if (lista === null) { setCarga({ tipo: 'sin_tabla' }); return }
        const extra = await leerExtra(cliente, lista).catch(() => ({ equipo: new Map(), autor: new Map(), fotos: new Map() }) as Extra)
        if (vivo) setCarga({ tipo: 'ok', lista, extra })
      })
      .catch((e: Error) => { if (vivo) setCarga({ tipo: 'error', mensaje: e.message }) })
    return () => { vivo = false }
  }, [cliente, trabajoId])

  if (carga.tipo === 'sin_tabla') return null
  async function verFoto(ruta: string) {
    setErrorFoto(null)
    try { setVista({ ruta, url: await enlaceFoto(cliente, ruta) }) } catch (e) { setErrorFoto((e as Error).message) }
  }
  return (
    <section className="ficha-trabajo-diagnosticos" aria-labelledby="diag-titulo">
      <h2 id="diag-titulo">Diagnóstico de los equipos</h2>
      <p className="suave pequeno">Lo escribe el técnico en el taller. Con este detalle se prepara el presupuesto valorado en la oficina.</p>
      {carga.tipo === 'cargando' ? <p className="suave">Cargando el diagnóstico…</p>
        : carga.tipo === 'error' ? <p className="error" role="alert">No se ha podido leer el diagnóstico: {carga.mensaje}</p>
        : carga.lista.length === 0 ? <p className="suave">Todavía no hay ningún equipo diagnosticado.</p> : (
          <ul className="diag-ficha">
            {carga.lista.map((d) => {
              const fotos = carga.extra.fotos.get(d.trabajo_equipo_id) ?? []
              return (
                <li key={d.id} className="bloque">
                  <strong>{carga.extra.equipo.get(d.trabajo_equipo_id) ?? 'Equipo del trabajo'}</strong>{' '}
                  <Insignia tono="info">{TEXTO_DIAGNOSTICADO}</Insignia>
                  <dl>
                    <dt>Qué le pasa</dt><dd>{d.averia}</dd>
                    <dt>Causa</dt><dd>{d.causa ?? '—'}</dd>
                    <dt>Qué haría falta</dt><dd>{d.necesita ?? '—'}</dd>
                    <dt>Horas estimadas</dt><dd>{textoHoras(d.horas_estimadas)}</dd>
                    <dt>Diagnosticado</dt>
                    <dd>{fechaHora(d.diagnosticado_en)} · {carga.extra.autor.get(d.autor) ?? 'Técnico'}{d.origen === 'MOVIL' ? ' · móvil' : ''}</dd>
                  </dl>
                  {fotos.length > 0 && (
                    <div className="botones">
                      {fotos.map((r, i) => vista?.ruta === r
                        ? <button key={r} type="button" className="secundario" onClick={() => setVista(null)}>Ocultar foto {i + 1}</button>
                        : <button key={r} type="button" className="secundario" onClick={() => void verFoto(r)}>Ver foto {i + 1}</button>)}
                    </div>
                  )}
                  {vista && fotos.includes(vista.ruta) && <img className="diag-foto" src={vista.url} alt={`Foto del equipo ${carga.extra.equipo.get(d.trabajo_equipo_id) ?? ''}`} />}
                </li>
              )
            })}
          </ul>
        )}
      {errorFoto && <p className="error" role="alert">No se ha podido abrir la foto: {errorFoto}</p>}
    </section>
  )
}
