// Datos → Series (01/01/2027, administración: «mantén SERIES en datos»). Antes era una entrada propia del menú Configurar. De momento solo
// su sitio y su título: el contenido está por definir y no se inventa ninguna tabla.
import { CabeceraDatos } from '../componentes/datos/CabeceraDatos'
import { FichaV2, FilaFicha } from '../componentes/ficha/PiezasFicha'

export function Series() {
  return (
    <FichaV2>
      <CabeceraDatos activa="series" titulo="Series" sub="Series de numeración." />
      <FilaFicha tono="neutra">Pendiente de definir.</FilaFicha>
    </FichaV2>
  )
}
