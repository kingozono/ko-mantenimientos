// Iconos del menú lateral, como en la maqueta v6 aprobada por el administrador (15/12): trazo fino, un icono distinto
// por entrada. Aparte de Icono.tsx (que no se toca): lo que no está aquí se pinta con el Icono de siempre. [C-PC]
import { Icono, type NombreIcono } from './Icono'

const TRAZOS_MENU = {
  panel: ['M3 3h7v7H3z', 'M14 3h7v7h-7z', 'M14 14h7v7h-7z', 'M3 14h7v7H3z'],
  calendario: ['M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M16 2v4', 'M8 2v4', 'M3 10h18',
    'M8 14h.01', 'M12 14h.01', 'M16 14h.01', 'M8 18h.01', 'M12 18h.01'],
  campana: ['M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9', 'M10.3 21a1.94 1.94 0 0 0 3.4 0'],
  telefono: ['M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.9.6 2.8.7a2 2 0 0 1 1.7 2z'],
  furgoneta: ['M2 4h13v12H2z', 'M15 8h4l3 3v5h-7', 'M4.5 18.5a2 2 0 1 0 4 0a2 2 0 1 0-4 0', 'M15.5 18.5a2 2 0 1 0 4 0a2 2 0 1 0-4 0'],
  'ruta-dia': ['M20 9V7a2 2 0 0 0-2-2h-6', 'M15 2l-3 3 3 3', 'M20 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2'],
  maletin: ['M2 9a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z', 'M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2', 'M2 13h20'],
  taller: ['M22 8.4V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.4a2 2 0 0 1 1.3-1.9l8-3.2a2 2 0 0 1 1.4 0l8 3.2A2 2 0 0 1 22 8.4z',
    'M6 22V10h12v12', 'M6 14h12', 'M6 18h12'],
  paquete: ['M21 8l-9-5-9 5v8l9 5 9-5z', 'M3 8l9 5 9-5', 'M12 13v8'],
  movimientos: ['M8 3L4 7l4 4', 'M4 7h16', 'M16 21l4-4-4-4', 'M20 17H4'],
  recibo: ['M5 2v20l2-1.5 2 1.5 2-1.5 2 1.5 2-1.5 2 1.5V2l-2 1.5L15 2l-2 1.5L11 2 9 3.5 7 2z', 'M9 8h6', 'M9 12h6', 'M9 16h4'],
  revision: ['M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z', 'M12 9v4', 'M12 17h.01'],
  datos: ['M3 5a9 3 0 1 0 18 0a9 3 0 1 0-18 0', 'M3 5v14a9 3 0 0 0 18 0V5', 'M3 12a9 3 0 0 0 18 0'],
  // #541: Mi jornada y Registro de jornada (reloj; el segundo, con su lista).
  reloj: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0', 'M12 7v5l3 2'],
  'reloj-lista': ['M3 11a8 8 0 1 0 16 0a8 8 0 1 0-16 0', 'M11 7v4l2.5 1.5', 'M16 19h6', 'M16 22h6'],
  enviado: ['M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2', 'M12 12v9', 'M16 16l-4-4-4 4'],
  // «Más» (barra del técnico en el móvil, maqueta MovilMas del 20/12): tres puntos.
  mas: ['M3.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0', 'M10.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0', 'M17.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0'],
  // 23/12 (administración, menú lateral contraíble del PC): las 3 rayas, la flecha de los apartados y un icono por apartado.
  hamburguesa: ['M4 6h16', 'M4 12h16', 'M4 18h16'],
  flecha: ['M6 9l6 6 6-6'],
  planificar: ['M9 3h6v3H9z', 'M9 4.5H7a2 2 0 0 0-2 2V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6.5a2 2 0 0 0-2-2h-2', 'M9 13l2 2 4-4'],
  seguir: ['M22 12h-4l-3 9L9 3l-3 9H2'],
  facturar: ['M17.5 6.5a7 7 0 1 0 0 11', 'M4 10h9', 'M4 14h9'],
  configurar: ['M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.3a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.7l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.3a2 2 0 0 1 1 1.7v.2a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.3a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.7v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.3a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2z',
    'M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0'],
} as const

export type NombreIconoMenu = keyof typeof TRAZOS_MENU
export type IconoDeMenu = NombreIconoMenu | NombreIcono

const esDeMenu = (n: string): n is NombreIconoMenu => Object.prototype.hasOwnProperty.call(TRAZOS_MENU, n)

export function IconoMenu({ nombre, className = 'icono' }: { nombre: IconoDeMenu; className?: string }) {
  if (!esDeMenu(nombre)) return <Icono nombre={nombre} className={className} />
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}
         strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" data-icono={nombre}>
      {TRAZOS_MENU[nombre].map((d) => <path key={d} d={d} />)}
    </svg>
  )
}
