// Mensajes de error del inicio de sesión, claros y en castellano.
// No dice si el email existe o no (no se da pistas a quien prueba cuentas).

type ErrorDeAuth = { name?: string; status?: number; code?: string; message?: string } | null | undefined

export const MENSAJES = {
  credenciales: 'Email o contraseña incorrectos.',
  sinConexion: 'No hay conexión con el servidor. Comprueba la cobertura o el wifi e inténtalo de nuevo.',
  demasiados: 'Demasiados intentos seguidos. Espera un minuto y vuelve a probar.',
  sinConfirmar: 'Esta cuenta aún no está activada. Pide a administración que la active.',
  sinPerfil: 'Tu cuenta no tiene acceso a KO-MTO. Pídeselo a administración.',
  googleCancelado: 'Has cancelado la entrada con Google.',
  googleSinTerminar: 'No se ha podido terminar la entrada con Google. Vuelve a intentarlo desde este mismo navegador.',
  faltanDatos: 'Escribe el email y la contraseña.',
  caducada: 'Tu sesión ha caducado. Vuelve a entrar: lo que hayas anotado sigue guardado en el móvil y se enviará al entrar.',
  faltaEmail: 'Escribe tu email.',
  recuperacionEnviada: 'Si ese email tiene cuenta, en unos minutos te llegará un enlace. Ábrelo en este mismo navegador.',
  recuperacionFallida: 'No se ha podido enviar el enlace. Inténtalo de nuevo.',
  contrasenaCorta: 'La contraseña nueva ha de tener al menos 10 caracteres.',
  contrasenasDistintas: 'Las dos contraseñas no coinciden.',
  contrasenaIgual: 'La contraseña nueva ha de ser distinta de la anterior.',
  contrasenaDebil: 'Esa contraseña es demasiado fácil de adivinar. Elige otra más larga o menos común.',
  enlaceCaducado: 'El enlace ha caducado o ya se usó. Pide otro desde «He olvidado mi contraseña».',
  contrasenaNoCambiada: 'No se ha podido cambiar la contraseña. Inténtalo de nuevo.',
  noSeCerro: 'No se ha podido cerrar la sesión en este dispositivo. Comprueba la conexión y vuelve a intentarlo.',
} as const

/**
 * Error con el que vuelve Google/Supabase en la URL (?error=…&error_code=…&error_description=…).
 * Con el registro libre desactivado, una cuenta de Google que administración no ha dado de alta vuelve
 * con «signup disabled» / «Signups not allowed»: es lo mismo que no tener perfil.
 */
export function mensajeDeVueltaOAuth(error: string, codigo: string, descripcion: string): string {
  const d = descripcion.toLowerCase()
  if (codigo === 'signup_disabled' || d.includes('signup') || d.includes('not allowed') || codigo === 'user_banned') return MENSAJES.sinPerfil
  if (error === 'access_denied') return MENSAJES.googleCancelado
  return MENSAJES.googleSinTerminar
}

export function mensajeDeError(e: ErrorDeAuth): string {
  if (!e) return 'No se ha podido entrar. Inténtalo de nuevo.'
  const code = e.code ?? ''
  const msg = (e.message ?? '').toLowerCase()
  if (e.name === 'AuthRetryableFetchError' || msg.includes('failed to fetch') || msg.includes('network')) {
    return MENSAJES.sinConexion
  }
  if (code === 'invalid_credentials' || msg.includes('invalid login credentials')) return MENSAJES.credenciales
  if (code === 'email_not_confirmed') return MENSAJES.sinConfirmar
  if (e.status === 429 || code.startsWith('over_') || code === 'too_many_requests') return MENSAJES.demasiados
  if (code === 'user_banned') return MENSAJES.sinPerfil
  return `No se ha podido entrar${e.status ? ` (error ${e.status})` : ''}. Inténtalo de nuevo.`
}

/** Error al pedir el enlace de recuperación. No dice si el email existe (Supabase tampoco lo dice). */
export function mensajeDeRecuperacion(e: ErrorDeAuth): string {
  if (!e) return MENSAJES.recuperacionFallida
  const msg = (e.message ?? '').toLowerCase()
  if (e.name === 'AuthRetryableFetchError' || msg.includes('failed to fetch') || msg.includes('network')) return MENSAJES.sinConexion
  if (e.status === 429 || (e.code ?? '').startsWith('over_') || e.code === 'too_many_requests') return MENSAJES.demasiados
  return MENSAJES.recuperacionFallida
}

/** Error al guardar la contraseña nueva. */
export function mensajeDeCambioContrasena(e: ErrorDeAuth): string {
  if (!e) return MENSAJES.contrasenaNoCambiada
  const code = e.code ?? ''
  const msg = (e.message ?? '').toLowerCase()
  if (e.name === 'AuthRetryableFetchError' || msg.includes('failed to fetch') || msg.includes('network')) return MENSAJES.sinConexion
  if (code === 'same_password') return MENSAJES.contrasenaIgual
  if (code === 'weak_password') return MENSAJES.contrasenaDebil
  if (e.name === 'AuthSessionMissingError' || code === 'session_not_found' || code === 'session_expired' || e.status === 401) return MENSAJES.enlaceCaducado
  if (e.status === 429 || code.startsWith('over_') || code === 'too_many_requests') return MENSAJES.demasiados
  return MENSAJES.contrasenaNoCambiada
}
