// Iconos de línea finos (trazo 1,75, 24×24), propios: sin librerías ni descargas. Siempre decorativos
// (aria-hidden): el texto de al lado es el que se lee.
export type NombreIcono = 'inicio' | 'ruta' | 'navegar' | 'mapa' | 'subir' | 'bajar' | 'calendario' | 'furgoneta' | 'telefono' | 'nube' | 'documento' | 'aviso' | 'llave' | 'camara' | 'campana' | 'pedido' | 'equipo' | 'salir' | 'maletin'

const TRAZOS: Record<NombreIcono, string[]> = {
  maletin: ['M3 8h18v12H3z', 'M8 8V5h8v3', 'M3 13h18'],
  inicio: ['M3 10.5 12 3l9 7.5', 'M5 9.5V21h14V9.5', 'M10 21v-6h4v6'],
  ruta: ['M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z', 'M18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z', 'M8 17h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7'],
  // Flecha de navegación de los mapas (la de «Navegar»); «ruta» se queda para el menú.
  navegar: ['M3 11 22 2 13 21 11 13Z'],
  mapa: ['M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11Z', 'M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z'],
  subir: ['M12 19V5', 'M6 11l6-6 6 6'],
  bajar: ['M12 5v14', 'M6 13l6 6 6-6'],
  calendario: ['M4 6h16v15H4z', 'M4 10h16', 'M8 3v4', 'M16 3v4', 'M8 14h3', 'M8 17h6'],
  furgoneta: ['M2 7h11v10H2z', 'M13 10h4.5l3.5 3.5V17h-8', 'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z', 'M17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z'],
  telefono: ['M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1Z'],
  nube: ['M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 9.5 4.25 4.25 0 0 0 7 18Z', 'M12 11v5', 'M9.5 13.5 12 11l2.5 2.5'],
  documento: ['M6 3h8l4 4v14H6z', 'M14 3v4h4', 'M9 12h6', 'M9 16h6'],
  aviso: ['M12 3 2 20h20Z', 'M12 10v4', 'M12 17h.01'],
  camara: ['M4 8h3l1.5-2h7L17 8h3v11H4z', 'M12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z'],
  campana: ['M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15Z', 'M10 20.5a2 2 0 0 0 4 0'],
  pedido: ['M9 3h6v3H9z', 'M7 4.5H5V21h14V4.5h-2', 'M9 11h6', 'M9 15h6', 'M9 19h3'],
  equipo: ['M3 7.5 12 3l9 4.5-9 4.5Z', 'M3 7.5v9L12 21l9-4.5v-9', 'M12 12v9'],
  salir: ['M10 4H5v16h5', 'M14 8l4 4-4 4', 'M18 12H9'],
  llave: ['M15 3a6 6 0 1 1-5.3 8.8L3 18.5V21h3v-2h2v-2h2l1.2-1.2A6 6 0 0 1 15 3Z', 'M16.5 7.5h.01'],
}

export function Icono({ nombre, className = 'icono' }: { nombre: NombreIcono; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}
         strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {TRAZOS[nombre].map((d) => <path key={d} d={d} />)}
    </svg>
  )
}
