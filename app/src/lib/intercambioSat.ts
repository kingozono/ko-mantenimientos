export type PoliticaSat = {
  politica_intercambio?: 'CONTRATO' | 'NO_AUTORIZADO' | 'POR_VISITA' | null
  referencia_intercambio?: string | null
}

export function avisoIntercambio(plan: PoliticaSat) {
  switch (plan.politica_intercambio) {
    case 'CONTRATO': return 'Autorizado por contrato · ' + (plan.referencia_intercambio || 'verificar referencia')
    case 'NO_AUTORIZADO': return 'No autorizado. Devolver los equipos originales.'
    case 'POR_VISITA': return 'Solicitar autorización en esta intervención.'
    default: return 'Pendiente. Verificar autorización antes de intercambiar.'
  }
}
