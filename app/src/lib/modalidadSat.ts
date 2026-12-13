// «Tipo de SAT» del plan (#325): modalidad habitual o preferida, una de las cinco acordadas el 11/12/2026.
// Los códigos son los de la base de datos (planes.modalidad_sat); nulo = «Sin definir». Repositorio público: sin datos.
export const MODALIDADES_SAT = ['RUTA_CENTRO', 'RUTA_TALLER', 'MENSAJERIA', 'TALLER', 'REMOTO'] as const
export type ModalidadSat = (typeof MODALIDADES_SAT)[number]

export const TEXTO_MODALIDAD_SAT: Record<ModalidadSat, string> = {
  RUTA_CENTRO: 'SAT Ruta Centro',
  RUTA_TALLER: 'SAT Ruta Taller',
  MENSAJERIA: 'SAT Mensajería',
  TALLER: 'SAT Taller',
  REMOTO: 'SAT Remoto',
}

export const AYUDA_MODALIDAD_SAT: Record<ModalidadSat, string> = {
  RUTA_CENTRO: 'El técnico se desplaza y lo hace en las instalaciones del cliente.',
  RUTA_TALLER: 'King-Ozono recoge los equipos, los trabaja en taller y los devuelve.',
  MENSAJERIA: 'Recogida y devolución por agencia; el trabajo se hace en taller.',
  TALLER: 'El cliente trae y retira el equipo del taller de King-Ozono.',
  REMOTO: 'Asistencia técnica a distancia.',
}

export const SIN_DEFINIR = 'Sin definir'

export const textoModalidadSat = (v: unknown) =>
  (v == null || v === '' ? SIN_DEFINIR : TEXTO_MODALIDAD_SAT[v as ModalidadSat] ?? String(v))
