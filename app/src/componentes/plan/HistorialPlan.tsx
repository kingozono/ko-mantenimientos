// Historiales de la ficha del plan con el diseño nuevo (23/12/2026): los servicios y la cronología por días. Mismos datos, textos y
// acciones que antes; solo cambia cómo se ven. [C-PC]
import { useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { agruparPorDia, horaEvento, origenEvento, textoEvento } from '../../lib/cronologia'
import { ES_CAMBIO_EQUIPO, textoCambioEquipo, type Evento, type Servicio } from '../../lib/ficha'
import { codigoTrabajo } from '../../lib/trabajoCodigo'
import { nombreTipo, type CatalogoNombres } from '../../lib/tiposTrabajo'
import { fechaCorta } from '../../lib/vencimientos'
import { ServicioHistorico } from '../ServicioHistorico'
import { TarjetaFicha } from '../ficha/PiezasFicha'
import { Insignia } from '../ui/Piezas'

const RESULTADO: Record<string, string> = { REALIZADO: 'Realizado', PARCIAL: 'Parcial', 'NO REALIZADO': 'No realizado', REPROGRAMADO: 'Reprogramado' }
const ORIGEN: Record<string, string> = { APP: 'registrado en la app', MIGRACION: 'cargado del Excel', EXTERNO_REVISAR: 'externo, por revisar', REGISTRO_DIFERIDO: 'registrado después' }

export function ServiciosPlan({ servicios, catalogo, cliente, usuarioId, planId, admin, alGuardar }: {
  servicios: Servicio[]; catalogo: CatalogoNombres; cliente: SupabaseClient; usuarioId: string; planId: string; admin: boolean; alGuardar: () => void
}) {
  return (
    <TarjetaFicha titulo="Historial de servicios" dato={servicios.length > 0 ? `${servicios.length} ${servicios.length === 1 ? 'servicio' : 'servicios'}` : undefined}>
      {servicios.length === 0 ? <p className="suave">Sin servicios.</p> : (
        <ul className="fv-lista" aria-label="Servicios del plan">
          {servicios.map((s) => (
            <li key={s.id} className={s.anulado ? 'fp-anulado' : undefined}>
              <span className="fv-lista-texto">
                <strong>{fechaCorta(s.fecha)} · {nombreTipo(s.tipo, catalogo)} · {RESULTADO[s.resultado] ?? s.resultado}</strong>
                <span>{ORIGEN[s.origen] ?? s.origen.toLowerCase()}{s.trabajo_id ? ` · trabajo ${codigoTrabajo(s.trabajo_id)}` : ''}</span>
                {s.notas && <span>{s.notas}</span>}
              </span>
              {(s.anulado || s.revisar) && <span className="fv-insignias">
                {s.anulado && <Insignia>Anulado</Insignia>}
                {s.revisar && <Insignia tono="aviso">Revisar</Insignia>}
              </span>}
              {admin && !s.anulado && <ServicioHistorico cliente={cliente} usuarioId={usuarioId} planId={planId} servicio={s} alGuardar={alGuardar} />}
            </li>
          ))}
        </ul>
      )}
      {admin && <div className="fp-pie"><ServicioHistorico cliente={cliente} usuarioId={usuarioId} planId={planId} alGuardar={alGuardar} /></div>}
    </TarjetaFicha>
  )
}

/** Con muchas anotaciones, primero las más recientes; el resto, con un botón. */
export const PRIMERAS_ANOTACIONES = 30

export function CronologiaPlan({ eventos, equipos, autores }: { eventos: Evento[]; equipos: Record<number, string>; autores: Record<string, string> }) {
  const [todas, setTodas] = useState(false)
  const n = eventos.length
  const vistas = todas ? eventos : eventos.slice(0, PRIMERAS_ANOTACIONES)
  return (
    <TarjetaFicha titulo="Cronología" dato={n > 0 ? `${n} ${n === 1 ? 'anotación' : 'anotaciones'}` : undefined}>
      {n === 0 ? <p className="suave">Sin eventos.</p> : agruparPorDia(vistas).map((d) => (
        <div className="fv-dia" key={d.clave}>
          <h3>{d.titulo}</h3>
          <ul>
            {d.eventos.map((e) => (
              <li key={e.id}>
                <time dateTime={e.ocurrido_en}>{horaEvento(e.ocurrido_en)}</time>
                <span className="fv-evento">{textoEvento(e.tipo)}
                  {ES_CAMBIO_EQUIPO(e.tipo) && <span className="fp-detalle">{textoCambioEquipo(e, equipos, autores)}</span>}
                  {e.tipo === 'servicio_historico_guardar' && (
                    <span className="fp-detalle">{e.datos.fecha_anterior ? `${fechaCorta(String(e.datos.fecha_anterior))} → ` : ''}{fechaCorta(String(e.datos.fecha_nueva))} · {String(e.datos.motivo)}</span>
                  )}
                </span>
                <span className="fv-origen">{origenEvento(e.origen)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {vistas.length < n && <div className="fp-pie"><button type="button" className="secundario" onClick={() => setTodas(true)}>Ver las {n} anotaciones</button></div>}
    </TarjetaFicha>
  )
}
