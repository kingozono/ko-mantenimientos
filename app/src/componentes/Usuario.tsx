import { useState } from 'react'
import { useSesion, type Rol } from '../lib/sesion'
import { useCola } from '../lib/cola/ProveedorCola'
import { borrarCopia } from '../lib/ruta'
import { Icono } from './ui/Icono'
import { usePc } from '../lib/pantalla'
import { useNavigate } from 'react-router-dom'
import { useMovilAdmin, usePantallaEstrecha } from '../lib/movilAdmin'
import { borrarCopiaEntrega } from '../lib/entrega'
import { borrarCopiaPiezas } from '../lib/copiaPiezas'
import { borrarCopiaChecks } from '../lib/checks'
import { borrarCopiaRecogida } from '../lib/recogida'

export const ETIQUETA_ROL: Record<Rol, string> = { administracion: 'Administrador', oficina: 'Oficina', tecnico: 'Técnico' }

export function FranjaVista() {
  const { estado, cambiarVista } = useSesion()
  const estrecha = usePantallaEstrecha()
  const navegar = useNavigate()
  if (estado.tipo !== 'dentro' || !estado.perfil.rolReal) return null
  const eraTecnico = estado.perfil.rol === 'tecnico'
  // 24/12: en el móvil, al volver de la vista del técnico se va a «Hoy»: sus pantallas no son de administración.
  const volver = () => { cambiarVista('administracion'); if (estrecha && eraTecnico) navegar('/') }

  return (
    <div className="franja-vista">
      <span role="status">Estás viendo la app como <strong>{ETIQUETA_ROL[estado.perfil.rol]}</strong>: solo lectura, no se guarda ningún cambio.</span>
      <button className="secundario" onClick={volver}>Volver a mi vista</button>
    </div>
  )
}

export function Usuario() {
  const { estado, cambiarVista } = useSesion()
  const pc = usePc()
  // 23/12: en el móvil de administración, el nombre, «Ver como» y «Cerrar sesión» van en «Más»; la cabecera queda libre.
  const movilAdmin = useMovilAdmin()
  if (estado.tipo !== 'dentro' || movilAdmin) return null
  const { nombre, rol, rolReal } = estado.perfil
  const esAdmin = (rolReal ?? rol) === 'administracion'
  // 21/12 (encargo 3A): en el móvil del técnico (la barra de abajo), «Cerrar sesión» va solo dentro de «Más».
  const enMas = rol === 'tecnico' && !pc

  return (
    <>
      <span className="usuario">{nombre} · {ETIQUETA_ROL[rolReal ?? rol]}</span>
      {esAdmin && <VerComo rol={rol} alCambiar={cambiarVista} />}
      {!enMas && <CerrarSesion />}
    </>
  )
}

/** «Ver como» (solo administración): en la cabecera o, en su móvil, en «Más». */
export function VerComo({ rol, alCambiar }: { rol: Rol; alCambiar: (rol: Rol) => void }) {
  return (
    <label className="selector-vista">
      <span className="suave pequeno">Ver como</span>
      <select aria-label="Ver la app como" value={rol} onChange={(e) => alCambiar(e.target.value as Rol)}>
        <option value="administracion">Administración</option>
        <option value="oficina">Oficina</option>
        <option value="tecnico">Técnico</option>
      </select>
    </label>
  )
}

/**
 * «Cerrar sesión», con el aviso de anotaciones sin enviar (#33). En la cabecera (`fila` falso: #303, en el móvil solo el icono) o,
 * en el móvil del técnico, como fila al final de «Más» (`fila`). Mismo comportamiento en los dos sitios.
 */
export function CerrarSesion({ fila = false }: { fila?: boolean }) {
  const { estado, salir } = useSesion()
  const [cerrando, setCerrando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmar, setConfirmar] = useState(false)
  const { pendientes } = useCola()
  if (estado.tipo !== 'dentro') return null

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
      borrarCopiaPiezas()
      borrarCopiaChecks()
      borrarCopiaRecogida()
    }
  }

  return (
    <>
      <button className={fila ? 'secundario cerrar-sesion-fila' : 'cerrar-sesion'} onClick={() => void cerrar()} disabled={cerrando || confirmar}
        title={fila ? undefined : 'Cerrar sesión'}>
        <Icono nombre="salir" /><span className={fila ? undefined : 'texto-cerrar-sesion'}>{cerrando ? 'Cerrando…' : 'Cerrar sesión'}</span>
      </button>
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
