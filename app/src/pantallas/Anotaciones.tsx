// Lo que el técnico ha anotado en este móvil y si ya llegó a la oficina.
import { useCola } from '../lib/cola/ProveedorCola'
import { TEXTO_ESTADO, type Anotacion } from '../lib/cola/tipos'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Cifras } from '../componentes/ui/Piezas'

const hora = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

const CLASE: Record<Anotacion['estado'], string> = {
  PENDIENTE: 'estado-ambar',
  REGISTRADA: 'estado-verde',
  CONFLICTO: 'estado-azul',
  RECHAZADA: 'estado-rojo',
}

export function Anotaciones() {
  const { anotaciones, pendientes, pendientesOtros, enviando, parada, enviarAhora } = useCola()
  return (
    <section className="anotaciones">
      <div className="titulo-con-accion">
        <TituloSeccion etiqueta="Cola del móvil" titulo="Anotaciones" />
        <button onClick={() => void enviarAhora()} disabled={enviando || pendientes === 0}>
          {enviando ? 'Enviando…' : 'Enviar ahora'}
        </button>
      </div>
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
        <p>No hay anotaciones en este móvil.</p>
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
