// Botones de anular y de dar de baja, en rojo en toda la app (administración, 23/12 18:29). Criterio único:
//  · el que ABRE la acción: fondo blanco, borde y texto rojos;
//  · el que la CONFIRMA (`confirma`): relleno rojo y texto blanco.
// «Cancelar» y «Volver» no van en rojo. Los colores están en estilos/botones-peligro.css.
import type { ButtonHTMLAttributes } from 'react'

export const claseAbrePeligro = 'secundario peligro'
export const claseConfirmaPeligro = 'peligro'

export function BotonPeligro({ confirma = false, type = 'button', ...resto }: ButtonHTMLAttributes<HTMLButtonElement> & { confirma?: boolean }) {
  return <button {...resto} type={type} className={confirma ? claseConfirmaPeligro : claseAbrePeligro} />
}
