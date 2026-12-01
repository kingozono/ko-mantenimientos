import { useState, type FormEvent } from 'react'
import { useSesion } from '../lib/sesion'
import { useCola } from '../lib/cola/ProveedorCola'
import logo from '../assets/logo-king-ozono.png'

export function Entrar({ aviso }: { aviso?: string }) {
  const { entrar } = useSesion()
  // Sin sesión, todo lo pendiente del móvil cuenta como «de otra cuenta»: aquí se ve cuánto espera.
  const { pendientesOtros } = useCola()
  const [email, setEmail] = useState('')
  const [contrasena, setContrasena] = useState('')
  const [ver, setVer] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(aviso ?? null)

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    setEnviando(true)
    setError(null)
    const fallo = await entrar(email, contrasena)
    setEnviando(false)
    if (fallo) {
      setError(fallo)
      setContrasena('')
    }
  }

  return (
    <main className="centrado">
      <form className="tarjeta formulario" onSubmit={enviar} noValidate>
        <img className="entrar-logo" src={logo} alt="King Ozono" width={175} height={44} />
        <h1>KO-MTO</h1>
        <p className="suave">Entra con tu email y tu contraseña.</p>
        {pendientesOtros > 0 && (
          <p className="aviso-linea" role="status">
            {pendientesOtros === 1 ? 'Hay 1 anotación guardada' : `Hay ${pendientesOtros} anotaciones guardadas`} en este
            dispositivo sin enviar. No se pierden: se enviarán cuando entre la cuenta que las hizo.
          </p>
        )}
        <label>
          Email
          <input type="email" inputMode="email" autoComplete="username" autoCapitalize="none"
                 spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          Contraseña
          <span className="con-boton">
            <input type={ver ? 'text' : 'password'} autoComplete="current-password" value={contrasena}
                   onChange={(e) => setContrasena(e.target.value)} required />
            <button type="button" className="secundario" onClick={() => setVer((v) => !v)}
                    aria-pressed={ver} aria-label={ver ? 'Ocultar contraseña' : 'Ver contraseña'}>
              {ver ? 'Ocultar' : 'Ver'}
            </button>
          </span>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
        <p className="suave pequeno">¿Sin cuenta o sin contraseña? Las da administración.</p>
      </form>
    </main>
  )
}
