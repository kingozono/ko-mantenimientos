// Cronología como línea de tiempo, agrupada por día, en español llano. Solo lectura. [C-PC]
import { agruparPorDia, horaEvento, origenEvento, textoEvento } from '../../lib/cronologia'
import type { Evento } from '../../lib/ficha'
import { TarjetaFicha } from './PiezasFicha'

export function CronologiaFicha({ eventos }: { eventos?: Evento[] }) {
  const n = eventos?.length ?? 0
  return (
    <TarjetaFicha titulo="Cronología" clase="fv-cronologia" dato={n > 0 ? `${n} ${n === 1 ? 'anotación' : 'anotaciones'}` : undefined}>
      {!eventos ? <p className="suave">No se ha podido leer la cronología.</p>
        : n === 0 ? <p className="suave">Sin eventos.</p>
        : agruparPorDia(eventos).map((d) => (
          <div className="fv-dia" key={d.clave}>
            <h3>{d.titulo}</h3>
            <ul>
              {d.eventos.map((e) => (
                <li key={e.id}>
                  <time dateTime={e.ocurrido_en}>{horaEvento(e.ocurrido_en)}</time>
                  <span className="fv-evento">{textoEvento(e.tipo)}</span>
                  <span className="fv-origen">{origenEvento(e.origen)}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
    </TarjetaFicha>
  )
}
