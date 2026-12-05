import { useState } from 'react'
import { useSesion, type Rol } from '../lib/sesion'
import { useCola } from '../lib/cola/ProveedorCola'
import { borrarCopia } from '../lib/ruta'
import { borrarCopiaEntrega } from '../lib/entrega'
import { borrarCopiaRecogida } from '../lib/recogida'

const ETIQUETA_ROL: Record<Rol, string> = { administracion: 'Administrador', oficina: 'Oficina', tecnico: 'Técnico' }

export function Usuario() {
  const { estado, salir } = useSesion()
  const [cerrando, setCerrando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmar, setConfirmar] = useState(false)
  const { pendientes } = useCola()
  if (estado.tipo !== 'dentro') return null
  const { nombre, rol } = estado.perfil

  async function cerrar(confirmado = false) {
    // Con anotaciones sin enviar se avisa antes: no se pierden, pero no saldrán hasta volver a entrar.
    if (pendientes > 0 && !confirmado) { setConfirmar(true); return }
    setConfirmar(false)
    setCerrando(true)
    setError(null)
    const fallo = await salir()
    setCerrando(false)
    if (fallo) setError(fallo)
    else {                      // lo guardado para ir sin cobertura no se queda en el móvil
      borrarCopia()
      borrarCopiaEntrega()
      borrarCopiaRecogida()
    }
  }

  return (
    <>
      <span className="usuario">{nombre} · {ETIQUETA_ROL[rol]}</span>
      <button onClick={() => void cerrar()} disabled={cerrando || confirmar}>{cerrando ? 'Cerrando…' : 'Cerrar sesión'}</button>
      {error && <p className="error error-flotante" role="alert">{error}</p>}
      {confirmar && (
        <div className="error-flotante confirmar-salir" role="alertdialog" aria-label="Cerrar sesión con anotaciones sin enviar">
          <p>
            Tienes {pendientes === 1 ? '1 anotación' : `${pendientes} anotaciones`} sin enviar. Se quedan guardadas en este
            dispositivo y se enviarán cuando vuelvas a entrar. ¿Cerrar sesión igualmente?
          </p>
          <div className="botones">
            <button onClick={() => void cerrar(true)}>Cerrar sesión</button>
            <button className="secundario" onClick={() => setConfirmar(false)}>Seguir dentro</button>
          </div>
        </div>
      )}
    </>
  )
}
