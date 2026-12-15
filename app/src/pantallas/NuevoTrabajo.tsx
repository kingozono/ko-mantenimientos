// «Nuevo trabajo» en el PC (PC-J): Administración y Oficina. Hoy abre Mantenimiento o Reparación sobre un plan con
// fn_trabajo_abrir; los demás tipos y «sin plan» se ven desactivados («pendiente de la base de datos»). [C-PC]
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { buscarDestinos, cargarDestinos, type Destino } from '../lib/avisos'
import { ClaveGuardado, GuardadoPendiente, esRechazoDefinitivo, textoError } from '../lib/escritura'
import {
  TEXTO_PENDIENTE_BD, TIPOS_NUEVO_TRABAJO, abrirTrabajo, validarNuevoTrabajo, type DatosNuevoTrabajo, type TipoNuevoTrabajo,
} from '../lib/nuevoTrabajo'

export function NuevoTrabajo({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const [params] = useSearchParams()
  const planInicial = params.get('plan')
  const ir = useNavigate()
  // Un alta sin confirmar (respuesta perdida) conserva su clave: el reintento no abre dos trabajos (como en Avisos).
  const [clave] = useState(() => new ClaveGuardado<DatosNuevoTrabajo>(`ko-mto-trabajo-nuevo:${perfil.id}`, { bloquear: true }))
  const pendiente = clave.pendiente()
  const [destinos, setDestinos] = useState<Destino[] | { error: string } | null>(null)
  const [busca, setBusca] = useState(planInicial ?? '')
  const [plan, setPlan] = useState<Destino | null>(null)
  const [tipo, setTipo] = useState<TipoNuevoTrabajo | ''>(pendiente?.tipo ?? '')
  const [cantidad, setCantidad] = useState(String(pendiente?.cantidad ?? 1))
  const [descripcion, setDescripcion] = useState(pendiente?.descripcion ?? '')
  const [sinConfirmar, setSinConfirmar] = useState(pendiente != null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    cargarDestinos(cliente).then((d) => {
      if (!vivo) return
      setDestinos(d)
      const quiero = pendiente?.plan_id ?? planInicial
      if (quiero) setPlan(d.find((x) => x.plan_id === quiero) ?? null)
    }).catch((e: Error) => { if (vivo) setDestinos({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, planInicial])

  // Solo planes: abrir un trabajo sin plan aún no existe en la base de datos.
  const encontrados = useMemo(() => (Array.isArray(destinos) ? buscarDestinos(destinos.filter((d) => d.plan_id), busca) : []), [destinos, busca])

  async function guardar(ev: FormEvent) {
    ev.preventDefault()
    setError(null)
    const datos: Partial<DatosNuevoTrabajo> = sinConfirmar && pendiente ? pendiente
      : { tipo: tipo || undefined, plan_id: plan?.plan_id ?? undefined, cantidad: Number(cantidad), descripcion }
    const mal = validarNuevoTrabajo(datos)
    if (mal) { setError(mal); return }
    const d = datos as DatosNuevoTrabajo
    let k: string
    try {
      k = clave.para(JSON.stringify([d.tipo, d.plan_id, d.cantidad, d.descripcion.trim()]), d)
    } catch (e) {
      if (e instanceof GuardadoPendiente) { setSinConfirmar(true); setError(e.message); return }
      throw e
    }
    setOcupado(true)
    const r = await abrirTrabajo(cliente, perfil.id, k, d)
    setOcupado(false)
    if (!r.error) {
      clave.olvidar()
      const id = Number(r.data)
      ir(Number.isFinite(id) && id > 0 ? `/trabajos/${id}` : '/trabajos')
      return
    }
    if (esRechazoDefinitivo(r)) { clave.olvidar(); setSinConfirmar(false) } else setSinConfirmar(true)
    setError(textoError(r))
  }

  return (
    <section className="nuevo-trabajo">
      <TituloSeccion etiqueta="Trabajos" titulo="Nuevo trabajo" sub="Abre un trabajo para un plan. Después se identifican los equipos al recoger o en el taller." />
      {sinConfirmar && (
        <p className="aviso-linea" role="status">
          Hay un trabajo sin confirmar con estos datos (no llegó la respuesta). Pulsa «Comprobar y abrir»: si ya se abrió, no se repetirá.
        </p>
      )}
      <form onSubmit={(ev) => void guardar(ev)} aria-label="Nuevo trabajo" className="bloque form-nuevo-trabajo">
        <fieldset className="sin-marco" disabled={sinConfirmar || ocupado}>
          <fieldset className="campo">
            <legend>Para</legend>
            <label className="opcion-radio"><input type="radio" name="para" defaultChecked /> Un plan</label>
            <label className="opcion-radio desactivada"><input type="radio" name="para" disabled /> Sin plan: elegir cliente o centro
              <span className="suave pequeno"> ({TEXTO_PENDIENTE_BD})</span></label>
          </fieldset>
          {plan ? (
            <p className="destino-elegido">
              <span><strong>Plan:</strong> {plan.texto}</span>
              <button type="button" className="secundario" onClick={() => setPlan(null)}>Cambiar</button>
            </p>
          ) : (
            <fieldset className="campo">
              <legend>Plan (obligatorio)</legend>
              <input type="search" aria-label="Buscar plan" value={busca} placeholder="ID del plan, cliente, centro o población"
                onChange={(e) => setBusca(e.target.value)} autoComplete="off" />
              {destinos === null ? <p className="suave pequeno">Cargando planes…</p>
                : 'error' in destinos ? <p className="error">No se han podido leer los planes: {destinos.error}</p>
                : busca.trim() && encontrados.length === 0 ? <p className="suave pequeno">Ninguno coincide.</p>
                : (
                  <ul className="destinos">
                    {encontrados.map((d) => (
                      <li key={d.plan_id!}><button type="button" className="secundario" onClick={() => setPlan(d)}>{d.texto}</button></li>
                    ))}
                  </ul>
                )}
            </fieldset>
          )}
          <fieldset className="campo">
            <legend>Tipo (obligatorio)</legend>
            {TIPOS_NUEVO_TRABAJO.map((t) => (
              <label key={t.valor} className={`opcion-radio${t.disponible ? '' : ' desactivada'}`}>
                <input type="radio" name="tipo" value={t.valor} checked={tipo === t.valor} disabled={!t.disponible}
                  onChange={() => setTipo(t.valor)} /> {t.texto}
                {!t.disponible && <span className="suave pequeno"> ({TEXTO_PENDIENTE_BD})</span>}
              </label>
            ))}
          </fieldset>
          <label className="campo">Equipos que se esperan
            <input type="number" min={1} step={1} value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
          </label>
          <label className="campo">Descripción
            <textarea rows={3} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
          </label>
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="botones">
          <button type="submit" disabled={ocupado}>{ocupado ? 'Guardando…' : sinConfirmar ? 'Comprobar y abrir' : 'Abrir trabajo'}</button>
          <button type="button" className="secundario" disabled={ocupado} onClick={() => ir(-1)}>Cancelar</button>
        </div>
      </form>
    </section>
  )
}
