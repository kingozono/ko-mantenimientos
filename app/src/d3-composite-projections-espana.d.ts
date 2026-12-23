// Tipos de la proyección de España de d3-composite-projections importada por su fichero (MapaEspana.tsx): el paquete
// publica un UMD en «main» que Vitest toma en lugar del módulo ES, así que se importa el fuente ES directamente.
declare module 'd3-composite-projections/src/conicConformalSpain.js' {
  import type { GeoProjection } from 'd3-geo'
  export default function geoConicConformalSpain(): GeoProjection & { getCompositionBorders: () => string }
}
