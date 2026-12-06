// Elegir la contraseña nueva tras abrir el enlace de «He olvidado mi contraseña» (#206).
import { useState, type FormEvent } from 'react'
import { useSesion } from '../lib/sesion'
import { MENSAJES } from '../lib/errores'
import logo from '../assets/logo-king-ozono.png'

export const LARGO_MINIMO = 10

export function ContrasenaNueva() {
  const { cambiarContrasena, salir } = useSesion()
  const [nueva, setNueva] = useState('')
  const [repetida, setRepetida] = useState('')
  const [ver, setVer] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function guardar(ev: FormEvent) {
    ev.preventDefault()
    setError(null)
    if (nueva.length < LARGO_MINIMO) return setError(MENSAJES.contrasenaCorta)
    if (nueva !== repetida) return setError(MENSAJES.contrasenasDistintas)
    setEnviando(true)
    const fallo = await cambiarContrasena(nueva)
    setEnviando(false)
    // Sin fallo, la sesión ya está dentro y la app sigue sola; con fallo se queda aquí con el motivo.
    if (fallo) setError(fallo)
  }

  return (
    <main className="centrado">
      <form className="tarjeta formulario" onSubmit={guardar} noValidate>
        <img className="entrar-logo" src={logo} alt="King Ozono" width={175} height={44} />
        <h1>Elige tu contraseña nueva</h1>
        <p className="suave">Mínimo {LARGO_MINIMO} caracteres. Es la reserva por si Google no está disponible.</p>
        <label>
          Contraseña nueva
          <span className="con-boton">
            <input type={ver ? 'text' : 'password'} autoComplete="new-password" value={nueva}
                   onChange={(e) => setNueva(e.target.value)} required />
            <button type="button" className="secundario" onClick={() => setVer((v) => !v)}
                    aria-pressed={ver} aria-label={ver ? 'Ocultar contraseña' : 'Ver contraseña'}>
              {ver ? 'Ocultar' : 'Ver'}
            </button>
          </span>
        </label>
        <label>
          Repite la contraseña
          <input type={ver ? 'text' : 'password'} autoComplete="new-password" value={repetida}
                 onChange={(e) => setRepetida(e.target.value)} required />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="secundario" disabled={enviando}>{enviando ? 'Guardando…' : 'Guardar y entrar'}</button>
        <button type="button" className="enlace-boton" onClick={() => void salir()} disabled={enviando}>Cancelar y salir</button>
      </form>
    </main>
  )
}
