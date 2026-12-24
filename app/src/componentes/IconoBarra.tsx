// Iconos propios de la barra inferior del técnico en el móvil (decisión del 21/12/2026, encargo 3A): Ruta = chincheta,
// Trabajos = portapapeles con lista, Equipos = tres cubos, Más = tres rayas. SVG en línea, sin librerías, trazo como el resto
// del menú. Aparte de Icono.tsx e IconoMenu.tsx (que no se tocan). Cada uno lleva su `data-icono` fijo para las pruebas. [C-MÓVIL]
export const TRAZOS_BARRA = {
  chincheta: ['M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z', 'M9.5 10a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0'],
  portapapeles: ['M8 4H6.5A2.5 2.5 0 0 0 4 6.5v13A2.5 2.5 0 0 0 6.5 22h11a2.5 2.5 0 0 0 2.5-2.5v-13A2.5 2.5 0 0 0 17.5 4H16',
    'M9 2.5h6a1 1 0 0 1 1 1V5a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1z', 'M8 11h.01', 'M11 11h5', 'M8 15h.01', 'M11 15h5',
    'M8 19h.01', 'M11 19h3'],
  cubos: ['M12 2l4.5 2.25v5L12 11.5l-4.5-2.25v-5z', 'M7.5 4.25L12 6.5l4.5-2.25', 'M12 6.5v5', 'M7.5 12.25l4.5 2.25v5L7.5 21.75l-4.5-2.25v-5z', 'M3.0 14.5L7.5 16.75l4.5-2.25', 'M7.5 16.75v5', 'M16.5 12.25l4.5 2.25v5L16.5 21.75l-4.5-2.25v-5z', 'M12.0 14.5L16.5 16.75l4.5-2.25', 'M16.5 16.75v5'],
  rayas: ['M4 6h16', 'M4 12h16', 'M4 18h16'],
  // Barra del móvil de administración (23/12/2026): Hoy y Buscar; las otras tres son las de arriba.
  casa: ['M4 10.5L12 4l8 6.5', 'M6 9v9.5a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5V9', 'M10 20v-5.5h4V20'],
  lupa: ['M11 18a7 7 0 1 0 0-14a7 7 0 0 0 0 14z', 'M20.5 20.5l-4.5-4.5'],
} as const

export type NombreIconoBarra = keyof typeof TRAZOS_BARRA

export function IconoBarra({ nombre }: { nombre: NombreIconoBarra }) {
  return (
    <svg className="icono icono-barra" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}
         strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" data-icono={nombre}>
      {TRAZOS_BARRA[nombre].map((d) => <path key={d} d={d} />)}
    </svg>
  )
}
