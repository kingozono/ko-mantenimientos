// Mapa coroplético de España por provincias o comunidades autónomas (Mapa de Planes SAT, 22/12/2026).
// Sin servicios externos: el contorno viene del paquete npm `es-atlas` (TopoJSON del Instituto Geográfico Nacional,
// CC BY 4.0; paquete MIT) y se dibuja en SVG con `topojson-client` y `d3-geo`. La proyección `geoConicConformalSpain`
// (d3-composite-projections, BSD-3) recoloca Canarias junto a la península, con su recuadro, como es habitual.
// Se carga aparte (React.lazy en la pantalla), para no engordar el resto de la app.
import { useMemo, type KeyboardEvent } from 'react'
import { feature } from 'topojson-client'
import { geoPath } from 'd3-geo'
// Por su fichero ES (ver src/d3-composite-projections-espana.d.ts).
import geoConicConformalSpain from 'd3-composite-projections/src/conicConformalSpain.js'
import type { FeatureCollection, Geometry } from 'geojson'
import type { GeometryCollection, Topology } from 'topojson-specification'
import atlas from 'es-atlas/es/provinces.json'

export type ModoMapa = 'provincia' | 'comunidad'

type Props = {
  modo: ModoMapa
  /** Color de cada provincia o comunidad (código INE). Las que no estén, en gris. */
  colores: Map<string, string>
  /** Texto accesible de cada una («Bizkaia: 12 centros»). */
  etiquetas: Map<string, string>
  seleccion: string | null
  onElegir: (codigo: string) => void
  titulo: string
}

const ANCHO = 960
const ALTO = 560
const SIN_DATOS = '#eeedef'
// Gibraltar (54 en provincias, 20 en comunidades) no es territorio español: se pinta de fondo y no se elige.
const NO_ELEGIBLE = { provincia: '54', comunidad: '20' } as const

type Props2 = { name: string }
const topo = atlas as unknown as Topology<{ provinces: GeometryCollection<Props2>; autonomous_regions: GeometryCollection<Props2> }>

export function MapaEspana({ modo, colores, etiquetas, seleccion, onElegir, titulo }: Props) {
  const { formas, bordes } = useMemo(() => {
    const objeto = modo === 'provincia' ? topo.objects.provinces : topo.objects.autonomous_regions
    const fc = feature(topo, objeto) as FeatureCollection<Geometry, Props2>
    const proyeccion = geoConicConformalSpain().fitSize([ANCHO, ALTO], fc)
    const camino = geoPath(proyeccion)
    return {
      formas: fc.features.map((f) => ({ codigo: String(f.id), nombre: f.properties.name, d: camino(f) ?? '' })),
      bordes: proyeccion.getCompositionBorders(),
    }
  }, [modo])

  const teclado = (codigo: string) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onElegir(codigo) }
  }

  return (
    <figure className="mapa-espana">
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} role="group" aria-label={titulo} className="mapa-espana-svg">
        {formas.map((f) => {
          if (f.codigo === NO_ELEGIBLE[modo]) return <path key={f.codigo} d={f.d} className="mapa-forma fuera" aria-hidden="true" />
          const elegida = seleccion === f.codigo
          const etiqueta = etiquetas.get(f.codigo) ?? f.nombre
          return (
            <path key={f.codigo} d={f.d} data-codigo={f.codigo} role="button" tabIndex={0} aria-label={etiqueta} aria-pressed={elegida}
              className={`mapa-forma${elegida ? ' elegida' : ''}`} fill={colores.get(f.codigo) ?? SIN_DATOS}
              onClick={() => onElegir(f.codigo)} onKeyDown={teclado(f.codigo)}>
              <title>{etiqueta}</title>
            </path>
          )
        })}
        <path d={bordes} className="mapa-recuadro" aria-hidden="true" />
      </svg>
      <figcaption className="mapa-atribucion">Contorno: © Instituto Geográfico Nacional (CC BY 4.0), paquete es-atlas. Canarias, recolocada.</figcaption>
    </figure>
  )
}

export default MapaEspana
