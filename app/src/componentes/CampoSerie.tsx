// Número de serie con la casilla «Es la pegatina del taller» (#282). Repositorio público: sin datos.
import { serieAEnviar } from '../lib/pegatina'

export function CampoSerie({ etiqueta, serie, alCambiarSerie, pegatina, alCambiarPegatina }: {
  etiqueta: string; serie: string; alCambiarSerie: (v: string) => void; pegatina: boolean; alCambiarPegatina: (v: boolean) => void
}) {
  const r = serieAEnviar(serie, pegatina)
  return (
    <>
      <label className="campo">{etiqueta}
        <input value={serie} onChange={(e) => alCambiarSerie(e.target.value)} autoComplete="off" autoCapitalize="characters"
          inputMode={pegatina ? 'numeric' : undefined} placeholder={pegatina ? '00001' : undefined} />
      </label>
      <label className="casilla">
        <input type="checkbox" checked={pegatina} onChange={(e) => alCambiarPegatina(e.target.checked)} />
        Es la pegatina del taller (5 cifras), porque el número de fábrica no se lee
      </label>
      {pegatina && serie.trim() !== '' && 'error' in r && <p className="aviso-linea" role="status">{r.error}</p>}
    </>
  )
}
