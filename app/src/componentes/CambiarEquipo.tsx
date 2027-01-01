// Intercambiar o sustituir un equipo en la visita (#177). El técnico elige el equipo que se retira
// (la fila del trabajo) e indica el que deja: modelo del catálogo + número de serie. Todo va a la
// cola del móvil y sale solo con cobertura; el reintento no duplica (clave de operación).
//   · Intercambio (trabajo de mantenimiento): el mantenimiento cuenta como hecho el día de la visita.
//   · Entregar otro (01/01/2027, desde Entrega): el original ya está terminado en el taller y se deja otro en su lugar.
//   · Sustitución (trabajo de reparación, incidencia): el averiado queda en la reparación y NO renueva el plan.
// Repositorio público: sin datos reales.
import { useState, type FormEvent } from 'react'
import { CampoSerie } from './CampoSerie'
import { serieAEnviar } from '../lib/pegatina'
import { useCola } from '../lib/cola/ProveedorCola'
import { hoyEnEspana } from '../lib/fechas'
import { modeloDe, type Modelo } from '../lib/recogida'

export type TipoCambio = 'intercambiar' | 'sustituir' | 'entregar_otro'

const TEXTO: Record<TipoCambio, {
  boton: string; formulario: string; enviar: string; operacion: 'trabajo_equipo_intercambiar' | 'trabajo_equipo_sustituir' | 'trabajo_entregar_otro'
  accion: string; nota: string
  /** El equipo de la fila: «Retiras» en la visita; al entregar, el que se queda en el taller. */
  deLaFila: string; enLugarDe: string
}> = {
  intercambiar: {
    boton: 'Intercambiar equipo', formulario: 'Intercambiar equipo', enviar: 'Anotar intercambio',
    operacion: 'trabajo_equipo_intercambiar', accion: 'Intercambio',
    nota: 'El que retiras sale del plan. El mantenimiento cuenta como hecho hoy.', deLaFila: 'Retiras', enLugarDe: 'retira',
  },
  sustituir: {
    boton: 'Sustituir equipo', formulario: 'Sustituir equipo', enviar: 'Anotar sustitución',
    operacion: 'trabajo_equipo_sustituir', accion: 'Sustitución',
    nota: 'El averiado sale del plan y va a reparación. No cuenta como mantenimiento.', deLaFila: 'Retiras', enLugarDe: 'retira',
  },
  entregar_otro: {
    boton: 'Entregar otro en su lugar', formulario: 'Entregar otro en lugar de', enviar: 'Anotar el equipo que dejas',
    operacion: 'trabajo_entregar_otro', accion: 'Otro equipo en su lugar',
    nota: '', deLaFila: 'En lugar de', enLugarDe: 'en lugar de',
  },
}

/** BD-17 (16/12, decisión del administrador): qué pasa con el equipo que se deja. Se PREGUNTA siempre, sin opción marcada:
 *  un valor por defecto perdería la cobertura en silencio o colaría préstamos en el plan. Va a la base como `cobertura`. */
export type Cobertura = 'SE_QUEDA' | 'TEMPORAL'
export const TEXTO_COBERTURA: Record<Cobertura, { opcion: string; consecuencia: string }> = {
  SE_QUEDA: { opcion: 'Sí, se queda en el centro', consecuencia: 'Pasa a ser del cliente: entra en el mantenimiento del plan en lugar del que retiras.' },
  TEMPORAL: { opcion: 'No, es un préstamo: vuelve', consecuencia: 'Se recupera más adelante: no entra en el mantenimiento del plan y queda marcado como préstamo.' },
}

/** Con el original ya terminado en el taller, las consecuencias son otras. */
const CONSECUENCIA_ENTREGA: Record<Cobertura, string> = {
  SE_QUEDA: 'Pasa a ser del cliente y entra en su plan. El original cuenta como entregado y pasa al almacén.',
  TEMPORAL: 'El original sigue por entregar. Cuando lo lleves, recoges el prestado desde esta misma pantalla.',
}

export function CambiarEquipo({ tipo, trabajoId, filaId, retiradoId, nombre, etiqueta, modelos, desactivado, fecha }: {
  tipo: TipoCambio
  trabajoId: number
  filaId: number
  retiradoId: number
  nombre: string                // equipo que se retira, tal como lo ve el técnico
  etiqueta: string              // «9001-01-01 · trabajo 51»
  modelos: Modelo[]
  desactivado?: boolean
  /** Solo al entregar: la fecha de la visita elegida en la pantalla. */
  fecha?: string
}) {
  const { anotar } = useCola()
  const t = TEXTO[tipo]
  const [abierto, setAbierto] = useState(false)
  const [modelo, setModelo] = useState('')
  const [serie, setSerie] = useState('')
  const [pegatina, setPegatina] = useState(false)   // #282
  const [cobertura, setCobertura] = useState<Cobertura | ''>('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const elegido = modeloDe(modelos, modelo)
  const listaId = `modelos-cambio-${filaId}`

  const cerrar = () => { setAbierto(false); setModelo(''); setSerie(''); setPegatina(false); setCobertura(''); setError(null) }

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    const m = modelo.trim()
    const r = serieAEnviar(serie, pegatina)
    if ('error' in r) { setError(r.error); return }
    const s = r.valor
    if (!m || !s) { setError('Indica el modelo y el número de serie del equipo que dejas.'); return }
    if (!cobertura) { setError('Indica si el equipo que dejas se queda en el centro o es un préstamo.'); return }
    setOcupado(true)
    setError(null)
    try {
      const nombreModelo = elegido?.nombre ?? m
      const args: Record<string, unknown> = {
        trabajo_id: trabajoId, trabajo_equipo_id: filaId, equipo_retirado_id: retiradoId,
        modelo: nombreModelo, numero_serie: s, cobertura,
        ...(elegido ? { modelo_id: elegido.id } : {}),
        ...(tipo === 'intercambiar' ? { fecha: hoyEnEspana() } : tipo === 'entregar_otro' ? { fecha: fecha ?? hoyEnEspana() } : {}),
      }
      await anotar(t.operacion, args,
        `${t.accion} · deja ${nombreModelo} · nº ${s} (${cobertura === 'SE_QUEDA' ? 'se queda' : 'préstamo'}) · ${t.enLugarDe} ${nombre} · ${etiqueta}`)
      cerrar()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setOcupado(false)
    }
  }

  if (!abierto) {
    return (
      <div className="botones">
        <button type="button" className="secundario" disabled={desactivado} aria-label={`${t.boton}: ${nombre}`}
          onClick={() => setAbierto(true)}>{t.boton}</button>
      </div>
    )
  }
  return (
    <form onSubmit={(ev) => void enviar(ev)} aria-label={`${t.formulario}: ${nombre}`} className="form-cambio-equipo">
      <p className="suave pequeno">{t.deLaFila}: {nombre}</p>
      <label className="campo">Modelo del equipo que dejas
        <input value={modelo} onChange={(e) => setModelo(e.target.value)} autoComplete="off" list={modelos.length > 0 ? listaId : undefined} />
      </label>
      {modelos.length > 0 && <datalist id={listaId}>{modelos.map((m) => <option key={m.id} value={m.nombre} />)}</datalist>}
      <CampoSerie etiqueta="Número de serie del que dejas" serie={serie} alCambiarSerie={setSerie} pegatina={pegatina} alCambiarPegatina={setPegatina} />
      <fieldset className="campo">
        <legend>¿Este equipo se queda en el centro?</legend>
        {(['SE_QUEDA', 'TEMPORAL'] as const).map((c) => (
          <label key={c} className="casilla">
            <input type="radio" name={`cobertura-${filaId}`} value={c} checked={cobertura === c} onChange={() => setCobertura(c)} />
            {' '}{TEXTO_COBERTURA[c].opcion}
          </label>
        ))}
        {cobertura && <p className="suave pequeno">{tipo === 'entregar_otro' ? CONSECUENCIA_ENTREGA[cobertura] : TEXTO_COBERTURA[cobertura].consecuencia}</p>}
      </fieldset>
      {t.nota && <p className="suave pequeno">{t.nota}</p>}
      {modelos.length > 0 && modelo.trim() && !elegido && (
        <p className="aviso-linea" role="status">Ese modelo no está en la lista: se dará de alta y lo revisará administración. Si es uno de la lista, elígelo.</p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="botones">
        <button type="submit" className="boton-grande" disabled={ocupado || !modelo.trim() || !serie.trim()}>{t.enviar}</button>
        <button type="button" className="secundario" onClick={cerrar}>Cancelar</button>
      </div>
    </form>
  )
}
