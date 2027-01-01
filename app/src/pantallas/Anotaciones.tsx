// Lo que el técnico ha anotado en este móvil y si ya llegó a la oficina.
// Móvil V1.2 · 1D (validado por administración el 23/12/2026): en el móvil del técnico (fuera del PC) se titula «Enviado», con las
// cifras Pendientes y Confirmadas (y No aplicadas si las hay) arriba, que filtran la lista, y cada anotación en su tarjeta con su
// píldora de estado. Solo apariencia: la cola, sus reintentos y «Enviar ahora» son los de siempre. En el PC (/enviados), sin cambios.
import { useState } from 'react'
import { useCola } from '../lib/cola/ProveedorCola'
import { TEXTO_ESTADO, type Anotacion } from '../lib/cola/tipos'
import { usePc } from '../lib/pantalla'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { CabeceraPantalla } from '../componentes/ui/CabeceraPantalla'
import { Cifras } from '../componentes/ui/Piezas'
import { AvisoMovil, CifraPulsable, CifrasPulsables, Pildora, TarjetaMovil, TituloSeccionMovil, type TonoMovil } from '../componentes/movil/PiezasMovil'

const hora = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

const CLASE: Record<Anotacion['estado'], string> = {
  PENDIENTE: 'estado-ambar',
  REGISTRADA: 'estado-verde',
  CONFLICTO: 'estado-azul',
  RECHAZADA: 'estado-rojo',
}

export function Anotaciones({ tecnico = false }: { tecnico?: boolean }) {
  const pc = usePc()
  return tecnico && !pc ? <EnviadoMovil /> : <AnotacionesClasica />
}

function AnotacionesClasica() {
  const { anotaciones, pendientes, pendientesOtros, enviando, parada, enviarAhora } = useCola()
  return (
    <section className="anotaciones">
      <CabeceraPantalla etiqueta="Lo anotado en este equipo" titulo="Enviados" sub="Lo que se ha registrado desde aquí y si ya ha llegado a la oficina."
        acciones={<button onClick={() => void enviarAhora()} disabled={enviando || pendientes === 0}>{enviando ? 'Enviando…' : 'Enviar ahora'}</button>} />
      <p className="suave" aria-live="polite">
        {pendientes === 0
          ? 'Todo enviado.'
          : `${pendientes} pendiente${pendientes > 1 ? 's' : ''} de enviar. Se guardan en el móvil y se envían solas al haber cobertura.`}
        {parada === 'SIN_RED' && pendientes > 0 && ' Ahora no hay conexión.'}
      </p>
      {pendientesOtros > 0 && (
        <p className="aviso-linea">
          En este móvil hay {pendientesOtros} anotación{pendientesOtros > 1 ? 'es' : ''} de otra cuenta. Se enviarán cuando esa persona entre.
        </p>
      )}
      {anotaciones.length > 0 && (
        <Cifras etiqueta="Resumen de las anotaciones" datos={[
          { valor: anotaciones.filter((a) => a.estado === 'PENDIENTE').length, texto: 'Sin enviar' },
          { valor: anotaciones.filter((a) => a.estado === 'REGISTRADA' || a.estado === 'CONFLICTO').length, texto: 'Enviadas' },
          { valor: anotaciones.filter((a) => a.estado === 'RECHAZADA').length, texto: 'No aplicadas' },
        ]} />
      )}
      {anotaciones.length === 0 ? (
        <p>No hay anotaciones en este equipo.</p>
      ) : (
        <ul className="lista-anotaciones">
          {anotaciones.map((a) => (
            <li key={a.clave} className={`anotacion anotacion-${a.estado.toLowerCase()}`}>
              <div className="anotacion-cabeza">
                <strong>{a.descripcion}</strong>
                <span className={`estado ${CLASE[a.estado]}`}>{TEXTO_ESTADO[a.estado]}</span>
              </div>
              <div className="suave pequeno">
                Hecha {hora(a.hecho_en)}{a.enviada_en ? ` · llegó ${hora(a.enviada_en)}` : ''}
                {a.estado === 'PENDIENTE' && a.intentos > 0 ? ` · ${a.intentos} intento${a.intentos > 1 ? 's' : ''}` : ''}
              </div>
              {a.estado === 'RECHAZADA' && a.ultimo_error && (
                <p className="error pequeno">{a.ultimo_error}. Avisa a la oficina.</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// ----------------------------------------------------------------------------- móvil del técnico (V1.2 · 1D)

type Filtro = 'pendientes' | 'confirmadas' | 'no-aplicadas'
const DE_FILTRO: Record<Filtro, (a: Anotacion) => boolean> = {
  pendientes: (a) => a.estado === 'PENDIENTE',
  confirmadas: (a) => a.estado === 'REGISTRADA' || a.estado === 'CONFLICTO',
  'no-aplicadas': (a) => a.estado === 'RECHAZADA',
}
const TONO: Record<Anotacion['estado'], TonoMovil> = { PENDIENTE: 'aviso', REGISTRADA: 'ok', CONFLICTO: 'info', RECHAZADA: 'alerta' }
const TITULO_FILTRO: Record<Filtro, string> = { pendientes: 'Pendientes de enviar', confirmadas: 'Confirmadas', 'no-aplicadas': 'No aplicadas' }

function EnviadoMovil() {
  const { anotaciones, pendientes, pendientesOtros, enviando, parada, enviarAhora } = useCola()
  const [filtro, setFiltro] = useState<Filtro | null>(null)
  const confirmadas = anotaciones.filter(DE_FILTRO.confirmadas).length
  const noAplicadas = anotaciones.filter(DE_FILTRO['no-aplicadas']).length
  const elegir = (f: Filtro) => setFiltro((antes) => (antes === f ? null : f))
  // Si la cifra elegida se queda a cero (p. ej., «No aplicadas» desaparece), se vuelve a ver todo.
  const activo = filtro === 'no-aplicadas' && noAplicadas === 0 ? null : filtro
  const lista = activo ? anotaciones.filter(DE_FILTRO[activo]) : anotaciones
  return (
    <section className="anotaciones enviado-v12">
      <TituloSeccion etiqueta="Lo anotado en este móvil" titulo="Enviado" />
      <p className="suave" aria-live="polite">
        {pendientes === 0
          ? 'Todo enviado.'
          : `${pendientes} pendiente${pendientes > 1 ? 's' : ''} de enviar. Se guardan en el móvil y se envían solas al haber cobertura.`}
        {parada === 'SIN_RED' && pendientes > 0 && ' Ahora no hay conexión.'}
      </p>
      {pendientesOtros > 0 && (
        <AvisoMovil>
          En este móvil hay {pendientesOtros} anotación{pendientesOtros > 1 ? 'es' : ''} de otra cuenta. Se enviarán cuando esa persona entre.
        </AvisoMovil>
      )}
      <CifrasPulsables etiqueta="Resumen de las anotaciones">
        <CifraPulsable valor={pendientes} texto="Pendientes" tono="aviso" icono={ICONO_RELOJ} elegida={activo === 'pendientes'} alPulsar={() => elegir('pendientes')} />
        <CifraPulsable valor={confirmadas} texto="Confirmadas" tono="ok" icono={ICONO_OK} elegida={activo === 'confirmadas'} alPulsar={() => elegir('confirmadas')} />
        {noAplicadas > 0 && (
          <CifraPulsable valor={noAplicadas} texto="No aplicadas" tono="alerta" icono={ICONO_AVISO} elegida={activo === 'no-aplicadas'} alPulsar={() => elegir('no-aplicadas')} />
        )}
      </CifrasPulsables>
      {pendientes > 0 && (
        <button type="button" className="mv-boton secundario" onClick={() => void enviarAhora()} disabled={enviando}>
          {enviando ? 'Enviando…' : 'Enviar ahora'}
        </button>
      )}
      <TituloSeccionMovil derecha={activo ? <button type="button" className="enlace enviado-ver-todas" onClick={() => setFiltro(null)}>Ver todas</button> : undefined}>
        {activo ? TITULO_FILTRO[activo] : 'Anotaciones'}
      </TituloSeccionMovil>
      {anotaciones.length === 0 ? (
        <TarjetaMovil><p className="suave">No hay anotaciones en este móvil.</p></TarjetaMovil>
      ) : lista.length === 0 ? (
        <TarjetaMovil><p className="suave">Ninguna en este grupo.</p></TarjetaMovil>
      ) : (
        <ul className="lista-limpia enviado-lista">
          {lista.map((a) => (
            <li key={a.clave} className={`mv-tarjeta mv-tarjeta-ajustada anotacion-${a.estado.toLowerCase()}`}>
              <div className="enviado-cabeza">
                <small>Hecha {hora(a.hecho_en)}{a.enviada_en ? ` · llegó ${hora(a.enviada_en)}` : ''}</small>
                <Pildora tono={TONO[a.estado]}>{TEXTO_ESTADO[a.estado]}</Pildora>
              </div>
              <strong className="enviado-texto">{a.descripcion}</strong>
              {a.estado === 'PENDIENTE' && a.intentos > 0 && (
                <small className="suave">{a.intentos} intento{a.intentos > 1 ? 's' : ''}</small>
              )}
              {a.estado === 'RECHAZADA' && a.ultimo_error && (
                <p className="error pequeno">{a.ultimo_error}. Avisa a la oficina.</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const trazo = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round',
  'aria-hidden': true, focusable: false } as const
const ICONO_RELOJ = <svg {...trazo}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
const ICONO_OK = <svg {...trazo}><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></svg>
const ICONO_AVISO = <svg {...trazo}><path d="M12 3 2 20h20Z" /><path d="M12 10v4" /><path d="M12 17h.01" /></svg>
