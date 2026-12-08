// Simular técnico en móvil (#271): solo administración. El móvil del técnico corre en un marco estrecho
// (320 o 360 px) con la app real, una base de datos Postgres de prueba DENTRO del navegador (migraciones
// reales del repositorio) y datos ficticios. Nada sale del navegador: ni operaciones, ni fotos, ni firmas.
// Los mandos del simulador quedan fuera del área del móvil.
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Perfil } from '../lib/sesion'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { NOMBRE_MARCO, type MensajeMarco, type MensajePanel } from '../simulador/aislamiento'

export const ANCHOS = [320, 360] as const

export function SimuladorTecnico({ perfil }: { perfil: Perfil }) {
  const [ancho, setAncho] = useState<(typeof ANCHOS)[number]>(360)
  const [conectado, setConectado] = useState(true)
  const [reinicio, setReinicio] = useState(0)
  const [estado, setEstado] = useState<{ listo?: { migraciones: number; ultima: string }; peticiones: number; bloqueadas: number; conectadoMarco?: boolean; error?: string }>({ peticiones: 0, bloqueadas: 0 })
  const marco = useRef<HTMLIFrameElement>(null)
  // La cobertura elegida manda: se reenvía al marco cuando termina de arrancar (también tras reiniciar),
  // porque los mandos se pueden tocar mientras la base de prueba se prepara.
  const conectadoElegido = useRef(true)
  const mandarRed = (v: boolean) => {
    const m: MensajePanel = { tipo: 'red', conectado: v }
    marco.current?.contentWindow?.postMessage(m, window.location.origin)
  }
  const esAdmin = (perfil.rolReal ?? perfil.rol) === 'administracion'

  useEffect(() => {
    const oir = (e: MessageEvent<MensajeMarco>) => {
      if (e.origin !== window.location.origin || e.source !== marco.current?.contentWindow) return
      const m = e.data
      if (m?.tipo === 'listo') {
        setEstado((s) => ({ ...s, listo: { migraciones: m.migraciones, ultima: m.ultima }, error: undefined }))
        mandarRed(conectadoElegido.current)
      } else if (m?.tipo === 'estado') setEstado((s) => ({ ...s, peticiones: m.peticiones, bloqueadas: m.bloqueadas, conectadoMarco: m.conectado }))
      else if (m?.tipo === 'error') setEstado((s) => ({ ...s, error: m.mensaje }))
    }
    window.addEventListener('message', oir)
    return () => window.removeEventListener('message', oir)
  }, [])

  function cambiarRed(v: boolean) {
    setConectado(v)
    conectadoElegido.current = v
    mandarRed(v)
  }
  function reiniciar() { setConectado(true); conectadoElegido.current = true; setEstado({ peticiones: 0, bloqueadas: 0 }); setReinicio((n) => n + 1) }

  if (!esAdmin) return <p role="alert">Solo administración puede simular el móvil del técnico.</p>

  return (
    <section className="simulador-tecnico">
      <TituloSeccion etiqueta="Pruebas" titulo="Simular técnico en móvil"
        sub="La app real del técnico con una base de datos de prueba dentro de este navegador y datos ficticios. Nada se envía a producción." />
      <div className="simulador-cuerpo">
        <div className="simulador-mandos" role="group" aria-label="Mandos del simulador">
          <fieldset>
            <legend>Ancho del móvil</legend>
            {ANCHOS.map((a) => (
              <label key={a}><input type="radio" name="ancho" checked={ancho === a} onChange={() => setAncho(a)} /> {a} px</label>
            ))}
          </fieldset>
          <fieldset>
            <legend>Cobertura</legend>
            <label><input type="radio" name="red" checked={conectado} onChange={() => cambiarRed(true)} /> Con cobertura</label>
            <label><input type="radio" name="red" checked={!conectado} onChange={() => cambiarRed(false)} /> Sin cobertura</label>
          </fieldset>
          <div className="botones">
            <button className="secundario" onClick={reiniciar}>Reiniciar simulación</button>
            <Link className="boton" to="/">Volver a mi vista</Link>
          </div>
          <dl className="simulador-estado" aria-live="polite">
            <dt>Base de prueba</dt>
            <dd>{estado.error ? <span className="error">{estado.error}</span>
              : estado.listo ? `${estado.listo.migraciones} migraciones (última: ${estado.listo.ultima})` : 'Preparando…'}</dd>
            <dt>Cobertura en el móvil</dt>
            <dd>{estado.conectadoMarco === undefined ? '—' : estado.conectadoMarco ? 'Con cobertura' : 'Sin cobertura'}</dd>
            <dt>Peticiones atendidas en el navegador</dt><dd>{estado.peticiones}</dd>
            <dt>Peticiones a otros sitios cortadas</dt><dd>{estado.bloqueadas}</dd>
          </dl>
          <p className="suave pequeno">
            Escenario ficticio (cliente 9001): una salida de hoy con una recogida, una entrega, un mantenimiento en el centro y
            otra recogida para posponer, y un trabajo en el taller. «Reiniciar» vuelve a empezar desde cero.
          </p>
        </div>
        <iframe key={reinicio} ref={marco} name={NOMBRE_MARCO} src="/marco-simulador.html" title="Móvil del técnico (simulación)"
          className="simulador-movil" style={{ width: `${ancho}px` }} />
      </div>
    </section>
  )
}
