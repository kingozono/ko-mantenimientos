// Cuadro de fecha de un filtro (#394). El navegador da por buena una fecha en cuanto el día o el mes tienen un dígito
// («1» → 01), así que aplicarla en cada cambio la devuelve a «01» antes de escribir el segundo «1».
// Con el teclado el valor se guarda aparte y se aplica al salir del cuadro o con Intro; con el calendario (sin teclas
// de por medio) se aplica al elegir el día.
import { useEffect, useRef, useState } from 'react'

export function FechaFiltro({ etiqueta, valor, min, max, onAplicar }: {
  etiqueta: string
  valor: string
  min?: string
  max?: string
  /** Recibe la fecha completa, o '' si el cuadro se ha vaciado. */
  onAplicar: (fecha: string) => void
}) {
  const [borrador, setBorrador] = useState(valor)
  const tecleando = useRef(false)
  useEffect(() => { if (!tecleando.current) setBorrador(valor) }, [valor])

  const aplicar = (fecha: string) => { tecleando.current = false; if (fecha !== valor) onAplicar(fecha) }
  return (
    <label>{etiqueta}{' '}
      <input
        type="date" value={borrador} min={min} max={max}
        onChange={(e) => { setBorrador(e.target.value); if (!tecleando.current) aplicar(e.target.value) }}
        onKeyDown={(e) => { if (e.key === 'Enter') aplicar(e.currentTarget.value); else tecleando.current = true }}
        onBlur={(e) => { if (tecleando.current) aplicar(e.currentTarget.value) }}
      />
    </label>
  )
}
