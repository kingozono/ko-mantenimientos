// Trabajos en la ficha del plan (23/12/2026): «Qué toca ahora» arriba, con la misma lógica que la lista de Trabajos, y la lista de
// todos con su avance. Con los equipos aún en el cliente no se ofrece darles entrada: se programa su recogida o se mira su salida. [C-PC]
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../../lib/sesion'
import type { Progreso } from '../../lib/ficha'
import { estadoCierre } from '../../lib/cerrarTrabajo'
import { textoFalta } from '../../lib/pasoTrabajo'
import { pasoDelPlan, type TrabajoDelPlan } from '../../lib/pasoPlan'
import type { LecturaRecogidas } from '../../lib/recogidaPrevista'
import { nombreTipo, type CatalogoNombres } from '../../lib/tiposTrabajo'
import { codigoTrabajo } from '../../lib/trabajoCodigo'
import { CerrarTrabajo } from '../CerrarTrabajo'
import { FilaFicha, TarjetaFicha } from '../ficha/PiezasFicha'
import { PasoTrabajo } from '../PasoTrabajo'
import { Insignia } from '../ui/Piezas'

const ESTADO: Record<string, { texto: string; tono: 'info' | 'ok' | 'neutra' }> = {
  ABIERTO: { texto: 'Abierto', tono: 'info' }, CERRADO: { texto: 'Cerrado', tono: 'ok' }, ANULADO: { texto: 'Anulado', tono: 'neutra' },
}

/** PC-J: nuevo trabajo con este plan ya elegido (Administración y Oficina). Con otro abierto, en segundo plano, con la lista. */
function NuevoTrabajo({ planId, secundario = false }: { planId: string; secundario?: boolean }) {
  return <Link className={secundario ? 'boton secundario' : 'boton'} to={`/trabajos/nuevo?plan=${encodeURIComponent(planId)}`}>Nuevo trabajo</Link>
}

/** Lo que toca hacer con los trabajos abiertos del plan; sin ninguno, abrir uno nuevo. */
export function AhoraPlan({ cliente, perfil, planId, abiertos, catalogo, recogidas, aperturas, alHacer }: {
  cliente: SupabaseClient; perfil: Perfil; planId: string; abiertos: TrabajoDelPlan[]; catalogo: CatalogoNombres
  recogidas: LecturaRecogidas; aperturas: Map<number, string>; alHacer: () => void
}) {
  return (
    <TarjetaFicha titulo="Qué toca ahora" clase="fv-ahora">
      {abiertos.length === 0 && <p className="suave">Este plan no tiene trabajos abiertos.</p>}
      {abiertos.map((t) => {
        const cierre = estadoCierre(t)
        const paso = pasoDelPlan(t, perfil.rol)
        return (
          <div className="fp-ahora-trabajo" key={t.id} role="group" aria-label={`Siguiente paso de ${codigoTrabajo(t.id)}`}>
            <p className="fp-ahora-cual"><Link to={`/trabajos/${t.id}`}>{codigoTrabajo(t.id)}</Link> · {nombreTipo(t.tipo, catalogo)}</p>
            {(paso || cierre.tipo === 'si') && (
              <div className="fv-ahora-acciones">
                {paso && <PasoTrabajo cliente={cliente} usuarioId={perfil.id} rol={perfil.rol} trabajo={{ ...t, abierto_en: aperturas.get(t.id) ?? '' }} recogidas={recogidas} alHacer={alHacer} />}
                {cierre.tipo === 'si' && (
                  <CerrarTrabajo cliente={cliente} usuarioId={perfil.id} alCerrar={alHacer}
                    trabajo={{ trabajo_id: t.id, estado: t.estado, se_puede_cerrar: t.se_puede_cerrar, motivo_no_cerrable: t.motivo_no_cerrable }} />
                )}
              </div>
            )}
            {cierre.tipo === 'no' && <FilaFicha tono="aviso"><strong>Para cerrar el trabajo</strong> · {textoFalta(cierre.motivo)}</FilaFicha>}
          </div>
        )
      })}
      {abiertos.length === 0 && <div className="fv-ahora-acciones"><NuevoTrabajo planId={planId} /></div>}
    </TarjetaFicha>
  )
}

const uno = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`

/** «2 previstos · 1 terminado · 1 por entregar · 0 entregados». */
function avance(t: Progreso): string {
  return [t.alcance_vigente == null ? 'Sin cantidad' : uno(t.alcance_vigente, 'equipo previsto', 'equipos previstos'),
    uno(t.terminados, 'terminado', 'terminados'), `${t.pendientes_entrega} por entregar`, uno(t.entregados, 'entregado', 'entregados')].join(' · ')
}

export function TrabajosPlan({ planId, trabajos, catalogo, campo, recibe, oficina }: {
  planId: string; trabajos: Progreso[]; catalogo: CatalogoNombres; oficina: boolean
  /** Administración hace también el trabajo de campo (lo mismo que el técnico desde su ruta). */
  campo: boolean
  /** La oficina, que solo recibe e identifica equipos (#238). */
  recibe: boolean
}) {
  if (trabajos.length === 0) return null
  return (
    <TarjetaFicha titulo="Trabajos" dato={uno(trabajos.length, 'trabajo', 'trabajos')}>
      <ul className="fv-lista" aria-label="Trabajos del plan">
        {trabajos.map((t) => {
          const e = ESTADO[t.estado] ?? { texto: t.estado, tono: 'neutra' as const }
          return (
            <li key={t.trabajo_id} className="fp-trabajo" aria-label={`Trabajo ${codigoTrabajo(t.trabajo_id)}`}>
              <span className="fv-lista-texto">
                <Link to={`/trabajos/${t.trabajo_id}`}>{codigoTrabajo(t.trabajo_id)} · {nombreTipo(t.tipo, catalogo)}</Link>
                <span>{avance(t)}</span>
              </span>
              <Insignia tono={e.tono}>{e.texto}</Insignia>
              {t.estado === 'ABIERTO' && (campo || recibe) && (
                <span className="botones">
                  <Link className="boton secundario" to={`/trabajos/${t.trabajo_id}/recogida`}>Recogida e identificación</Link>
                  {campo && <Link className="boton secundario" to="/taller">Taller</Link>}
                  {campo && <Link className="boton secundario" to={`/trabajos/${t.trabajo_id}/entrega`}>Entrega y resultado</Link>}
                </span>
              )}
            </li>
          )
        })}
      </ul>
      {oficina && trabajos.some((t) => t.estado === 'ABIERTO') && <div className="fp-pie"><NuevoTrabajo planId={planId} secundario /></div>}
    </TarjetaFicha>
  )
}
