import type { Repuesto } from './PrepararIntercambio'
import { normalizar } from '../lib/recogida'
import { esPegatina } from '../lib/pegatina'
// Intercambiar o sustituir un equipo en la visita (#177). El técnico elige el equipo que se retira
// (la fila del trabajo) e indica el que deja: modelo del catálogo + número de serie. Todo va a la
// cola del móvil y sale solo con cobertura; el reintento no duplica (clave de operación).
//   · Intercambio (trabajo de mantenimiento): el mantenimiento cuenta como hecho el día de la visita.
//   · Sustitución (trabajo de reparación, incidencia): el averiado queda en la reparación y NO renueva el plan.
// Repositorio público: sin datos reales.
import { useState, type FormEvent } from 'react'
import { FirmaCliente, CONJUNTA, type ResultadoFirma } from './FirmaCliente'
import { marcarPendiente, quitarPendiente, textoFalloJustificante } from '../lib/cola/justificantePendiente'
import { CampoSerie } from './CampoSerie'
import { serieAEnviar } from '../lib/pegatina'
import { useCola } from '../lib/cola/ProveedorCola'
import { hoyEnEspana } from '../lib/fechas'
import { modeloDe, type Modelo } from '../lib/recogida'

export type TipoCambio = 'intercambiar' | 'sustituir'

/** #381 (P1 de R13 sobre 04638f0): sin consentimiento verificable no se registra el intercambio; el resto de la visita sigue. */
export const INTERCAMBIO_POSPUESTO = 'Intercambio pospuesto: hace falta la firma del cliente en esta visita o la autorización por contrato. Sigue con la recogida o la entrega como siempre.'

const TEXTO: Record<TipoCambio, {
  boton: string; formulario: string; enviar: string; operacion: 'trabajo_equipo_intercambiar' | 'trabajo_equipo_sustituir'
  accion: string; nota: string
}> = {
  intercambiar: {
    boton: 'Intercambiar equipo', formulario: 'Intercambiar equipo', enviar: 'Anotar intercambio',
    operacion: 'trabajo_equipo_intercambiar', accion: 'Intercambio',
    nota: 'El equipo que dejas queda en el centro y en el plan. El que retiras sale del plan. El mantenimiento cuenta como hecho hoy.',
  },
  sustituir: {
    boton: 'Sustituir equipo', formulario: 'Sustituir equipo', enviar: 'Anotar sustitución',
    operacion: 'trabajo_equipo_sustituir', accion: 'Sustitución',
    nota: 'El equipo que dejas queda en el centro y en el plan. El averiado sale del plan y va a reparación. No cuenta como mantenimiento.',
  },
}

export function CambiarEquipo({ tipo, trabajoId, filaId, retiradoId, nombre, etiqueta, modelos, desactivado, firmaDisponible, paradaId, preparados, alUsar, modeloRetirado, serieRetirada, politica, referencia }: {
  /** Política de intercambio del plan (#381): con CONTRATO y referencia, la autorización es previa. */
  politica?: 'CONTRATO' | 'NO_AUTORIZADO' | 'POR_VISITA' | null
  referencia?: string | null
  preparados?: Repuesto[]
  alUsar?: (serie: string) => void
  modeloRetirado?: string | null
  serieRetirada?: string | null
  firmaDisponible?: boolean
  paradaId?: number | null
  tipo: TipoCambio
  trabajoId: number
  filaId: number
  retiradoId: number
  nombre: string                // equipo que se retira, tal como lo ve el técnico
  etiqueta: string              // «9001-01-01 · trabajo 51»
  modelos: Modelo[]
  desactivado?: boolean
}) {
  const { anotar, anotarJustificante } = useCola()
  const contrato = politica === 'CONTRATO' && (referencia?.trim().length ?? 0) >= 3
  const t = TEXTO[tipo]
  const [abierto, setAbierto] = useState(false)
  const [modelo, setModelo] = useState('')
  const [serie, setSerie] = useState('')
  const [pegatina, setPegatina] = useState(false)   // #282
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const elegido = modeloDe(modelos, modelo)
  const listaId = `modelos-cambio-${filaId}`

  const [pendiente, setPendiente] = useState<{args: Record<string,unknown>; deja: string; retira: string} | null>(null)
  const cerrar = () => { setPendiente(null); setAbierto(false); setModelo(''); setSerie(''); setPegatina(false); setError(null) }

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    const m = modelo.trim()
    const r = serieAEnviar(serie, pegatina)
    if ('error' in r) { setError(r.error); return }
    const s = r.valor
    if (!m || !s) { setError('Indica el modelo y el número de serie del equipo que dejas.'); return }
    if (tipo === 'intercambiar' && (!normalizar(s) || !normalizar(m) || (normalizar(s) === normalizar(serieRetirada) && (esPegatina(s) || normalizar(m) === normalizar(modeloRetirado))))) {
      setError('Comprueba el modelo y la serie. El equipo de intercambio debe ser diferente del retirado.')
      return
    }
    setError(null)
    const nombreModelo = elegido?.nombre ?? m
    const args: Record<string, unknown> = {
      trabajo_id: trabajoId, trabajo_equipo_id: filaId, equipo_retirado_id: retiradoId,
      modelo: nombreModelo, numero_serie: s,
      ...(elegido ? { modelo_id: elegido.id } : {}),
      ...(tipo === 'intercambiar' ? { fecha: hoyEnEspana() } : {}),
    }
    const datos = { args: { ...args, ...(paradaId ? { parada_id: paradaId } : {}) }, deja: nombreModelo + ' · nº ' + s, retira: nombre }
    if (tipo === 'intercambiar' && firmaDisponible) {
      if (datos.deja.length > 190 || nombre.length > 190) { setError('El modelo o serie es demasiado largo para el justificante.'); return }
      setPendiente(datos)
    } else if (tipo === 'intercambiar' && !contrato) {
      // Sin la firma disponible en el móvil y sin contrato no hay consentimiento verificable: no se anota.
      setError(INTERCAMBIO_POSPUESTO)
    } else await registrar(datos)
  }

  function lineas(d: NonNullable<typeof pendiente>) {
    return [{ texto: 'Retira · ' + d.retira, cantidad: 1, equipo_id: retiradoId }, { texto: 'Deja · ' + d.deja, cantidad: 1 }]
  }

  async function registrar(d: NonNullable<typeof pendiente>, resultado?: ResultadoFirma) {
    // «Sin firma» solo vale con autorización previa por contrato; si no, el intercambio se pospone (#381).
    if (tipo === 'intercambiar' && resultado && !resultado.firma && !contrato) { setPendiente(null); setError(INTERCAMBIO_POSPUESTO); return }
    setOcupado(true)
    setError(null)
    try {
      // Con firma: se guarda con la clave de su justificante y sube ANTES que el intercambio (el servidor la exige).
      const claveFirma = tipo === 'intercambiar' && resultado?.firma ? crypto.randomUUID() : undefined
      const op = await anotar(t.operacion, d.args, `${t.accion} · deja ${d.deja} · retira ${d.retira} · ${etiqueta}`,
        claveFirma && resultado?.firma ? { clave: claveFirma, firma: resultado.firma } : undefined)
      if (tipo === 'intercambiar') alUsar?.(String(d.args.numero_serie))
      cerrar()
      if (resultado) {
        const { firma, motivo, textoFirmado } = resultado
        const datos = { operacion: op, trabajo_id: trabajoId, tipo: 'INTERCAMBIO' as const, filas: [filaId], cantidad: 1 }
        const vistos = lineas(d)
        marcarPendiente({ datos, lineas: vistos, etiqueta, texto: CONJUNTA })
        try {
          await anotarJustificante({ ...datos, motivo, vistos, texto: firma ? textoFirmado : undefined }, firma, 'Justificante de intercambio · ' + etiqueta, claveFirma)
          quitarPendiente(op)
        } catch (e) { throw new Error(textoFalloJustificante('INTERCAMBIO', e)) }
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setOcupado(false)
    }
  }

  if (pendiente) return <>
    <FirmaCliente titulo="Intercambio en una visita" modalidad="intercambio" texto={CONJUNTA}
      lineas={lineas(pendiente)} cantidad={1} botonConfirmar="Confirmar intercambio" desactivado={ocupado || desactivado}
      alConfirmar={r => registrar(pendiente, r)} alCancelar={() => setPendiente(null)} />
    {error && <p role="alert">{error}</p>}
  </>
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
      <p className="suave pequeno">Retiras: {nombre}</p>
      {tipo === 'intercambiar' && preparados?.map(r =>
        <button type="button" key={r.serie} className="secundario" onClick={() => {
          setModelo(r.modelo); setPegatina(esPegatina(r.serie)); setSerie(esPegatina(r.serie) ? r.serie.slice(3) : r.serie); setError(null)
        }}>Usar {r.modelo} · {r.serie}</button>)}
      <label className="campo">Modelo del equipo que dejas
        <input value={modelo} onChange={(e) => setModelo(e.target.value)} autoComplete="off" list={modelos.length > 0 ? listaId : undefined} />
      </label>
      {modelos.length > 0 && <datalist id={listaId}>{modelos.map((m) => <option key={m.id} value={m.nombre} />)}</datalist>}
      <CampoSerie etiqueta="Número de serie del que dejas" serie={serie} alCambiarSerie={setSerie} pegatina={pegatina} alCambiarPegatina={setPegatina} />
      <p className="suave pequeno">{t.nota}</p>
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
