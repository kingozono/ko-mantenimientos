// Mensajes de error del inicio de sesión, claros y en castellano.
// No dice si el email existe o no (no se da pistas a quien prueba cuentas).

type ErrorDeAuth = { name?: string; status?: number; code?: string; message?: string } | null | undefined

export const MENSAJES = {
  credenciales: 'Email o contraseña incorrectos.',
  sinConexion: 'No hay conexión con el servidor. Comprueba la cobertura o el wifi e inténtalo de nuevo.',
  demasiados: 'Demasiados intentos seguidos. Espera un minuto y vuelve a probar.',
  sinConfirmar: 'Esta cuenta aún no está activada. Pide a administración que la active.',
  sinPerfil: 'Tu cuenta no tiene acceso a KO-MTO. Pide el alta a administración.',
  faltanDatos: 'Escribe el email y la contraseña.',
  caducada: 'Tu sesión ha caducado. Vuelve a entrar: lo que hayas anotado sigue guardado en el móvil y se enviará al entrar.',
  noSeCerro: 'No se ha podido cerrar la sesión en este dispositivo. Comprueba la conexión y vuelve a intentarlo.',
} as const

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
