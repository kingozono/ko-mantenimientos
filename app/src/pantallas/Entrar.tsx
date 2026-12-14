import { useState, type FormEvent } from 'react'
import { useSesion } from '../lib/sesion'
import { useCola } from '../lib/cola/ProveedorCola'
import { MENSAJES } from '../lib/errores'
import logo from '../assets/logo-king-ozono.png'

export function Entrar({ aviso }: { aviso?: string }) {
  const { entrar, entrarConGoogle, pedirRecuperacion } = useSesion()
  const [aGoogle, setAGoogle] = useState(false)
  // Sin sesión, todo lo pendiente del móvil cuenta como «de otra cuenta»: aquí se ve cuánto espera.
  const { pendientesOtros } = useCola()
  const [email, setEmail] = useState('')
  const [contrasena, setContrasena] = useState('')
  const [ver, setVer] = useState(false)
  const [enviando, setEnviando] = useState(false)
  // «He olvidado mi contraseña» (#206): pide el email y manda el enlace.
  const [recuperar, setRecuperar] = useState(false)
  const [enviado, setEnviado] = useState(false)
  // Dónde se enseña el error: el aviso y lo de Google, arriba; lo del email y la contraseña, en su formulario.
  const [error, setError] = useState<{ texto: string; de: 'arriba' | 'email' } | null>(aviso ? { texto: aviso, de: 'arriba' } : null)

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    setEnviando(true)
    setError(null)
    const fallo = await entrar(email, contrasena)
    setEnviando(false)
    if (fallo) {
      setError({ texto: fallo, de: 'email' })
      setContrasena('')
    }
  }

  async function pedirEnlace(ev: FormEvent) {
    ev.preventDefault()
    setEnviando(true)
    setError(null)
    const fallo = await pedirRecuperacion(email)
    setEnviando(false)
    if (fallo) setError({ texto: fallo, de: 'email' })
    else setEnviado(true)
  }

  function abrirRecuperar(abrir: boolean) {
    setRecuperar(abrir); setEnviado(false); setError(null)
  }

  async function conGoogle() {
    setAGoogle(true)
    setError(null)
    const fallo = await entrarConGoogle()
    // Sin fallo, el navegador se va a Google; si falla, se queda aquí con el motivo.
    if (fallo) { setError({ texto: fallo, de: 'arriba' }); setAGoogle(false) }
  }

  if (recuperar) {
    return (
      <main className="centrado">
        <form className="tarjeta formulario" onSubmit={pedirEnlace} noValidate>
          <img className="entrar-logo" src={logo} alt="King Ozono" width={227} height={44} />
          <h1>He olvidado mi contraseña</h1>
          <p className="suave">Escribe tu email y te mandamos un enlace para elegir una contraseña nueva.</p>
          <label>
            Email
            <input type="email" inputMode="email" autoComplete="username" autoCapitalize="none"
                   spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          {enviado && <p className="aviso-linea" role="status">{MENSAJES.recuperacionEnviada}</p>}
          {error?.de === 'email' && <p className="error" role="alert">{error.texto}</p>}
          <button type="submit" className="secundario" disabled={enviando}>
            {enviando ? 'Enviando…' : enviado ? 'Enviar de nuevo' : 'Enviar enlace'}
          </button>
          <button type="button" className="enlace-boton" onClick={() => abrirRecuperar(false)}>Volver a entrar</button>
        </form>
      </main>
    )
  }

  return (
    <main className="centrado">
      <form className="tarjeta formulario" onSubmit={enviar} noValidate>
        <img className="entrar-logo" src={logo} alt="King Ozono" width={227} height={44} />
        <h1>KO-SERVICES · SAT-KO</h1>
        <p className="suave">Entra con tu cuenta de Google de King Ozono (@kingozono.com).</p>
        {pendientesOtros > 0 && (
          <p className="aviso-linea" role="status">
            {pendientesOtros === 1 ? 'Hay 1 anotación guardada' : `Hay ${pendientesOtros} anotaciones guardadas`} en este
            dispositivo sin enviar. No se pierden: se enviarán cuando entre la cuenta que las hizo.
          </p>
        )}
        <button type="button" className="entrar-google" onClick={() => void conGoogle()} disabled={aGoogle || enviando}>
          {aGoogle ? 'Abriendo Google…' : 'Entrar con Google'}
        </button>
        {error?.de === 'arriba' && <p className="error" role="alert">{error.texto}</p>}
        <p className="separador-entrar"><span>o, como reserva, con email y contraseña</span></p>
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
        {error?.de === 'email' && <p className="error" role="alert">{error.texto}</p>}
        <button type="submit" className="secundario" disabled={enviando || aGoogle}>{enviando ? 'Entrando…' : 'Entrar'}</button>
        <button type="button" className="enlace-boton" onClick={() => abrirRecuperar(true)}>He olvidado mi contraseña</button>
        <p className="suave pequeno">¿Sin cuenta o sin contraseña? Las da administración.</p>
      </form>
    </main>
  )
}
