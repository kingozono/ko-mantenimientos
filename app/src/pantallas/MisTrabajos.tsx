// «Mis trabajos» (técnico): trabajos abiertos que se terminan desde el móvil, también los que no tienen parada ni equipos en el taller
// (fabricación, trabajo interno, asistencia remota…). Cada uno lleva al mismo formulario que la ruta del día y el Taller. [C-MÓVIL]
import { Insignia } from '../componentes/ui/Piezas'
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { EnlaceTerminar } from '../componentes/EnlaceTerminar'
import { esErrorDeRed, guardarListaMisTrabajos, leerListaMisTrabajos, type TrabajoACerrar } from '../lib/cerrarTipoNuevo'
import { cargarMisTrabajos } from '../lib/misTrabajos'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { nombreTipo } from '../lib/tiposTrabajo'

type Estado = { tipo: 'cargando' } | { tipo: 'ok'; trabajos: TrabajoACerrar[]; copia?: boolean } | { tipo: 'error'; sinRed: boolean; mensaje: string }

export function MisTrabajos({ cliente, usuarioId }: { cliente: SupabaseClient; usuarioId: string }) {
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' })
  const [intento, setIntento] = useState(0)
  useEffect(() => {
    let vivo = true
    setEstado({ tipo: 'cargando' })
    cargarMisTrabajos(cliente, usuarioId)
      .then((trabajos) => { if (vivo) { guardarListaMisTrabajos(usuarioId, trabajos); setEstado({ tipo: 'ok', trabajos }) } })
      .catch((e: Error) => {
        if (!vivo) return
        const m = String(e?.message ?? e); const sinRed = esErrorDeRed(m)
        // Sin cobertura: la última lista vista con cobertura (de este usuario y este entorno), dicho claramente.
        const copia = sinRed ? leerListaMisTrabajos(usuarioId) : null
        setEstado(copia ? { tipo: 'ok', trabajos: copia, copia: true } : { tipo: 'error', sinRed, mensaje: m })
      })
    return () => { vivo = false }
  }, [cliente, usuarioId, intento])
  return (
    <section>
      <TituloSeccion etiqueta="Técnico" titulo="Mis trabajos" sub="Trabajos abiertos que terminas desde el móvil (incidencia, diagnóstico, asistencia remota, fabricación, alquiler, interno)." />
      <p><button className="secundario" onClick={() => setIntento((n) => n + 1)} disabled={estado.tipo === 'cargando'}>Actualizar</button></p>
      {estado.tipo === 'cargando' && <p className="suave">Cargando tus trabajos…</p>}
      {estado.tipo === 'error' && (
        <p className="error" role="alert">
          {estado.sinRed ? 'Sin cobertura: no se puede leer la lista. Si ya abriste un trabajo con cobertura, puedes terminarlo igualmente desde su enlace.' : `No se ha podido leer la lista: ${estado.mensaje}`}
        </p>
      )}
      {estado.tipo === 'ok' && estado.copia && <p className="suave pequeno" role="status">Sin cobertura: esta es la última lista guardada en este móvil; puede no estar al día.</p>}
      {estado.tipo === 'ok' && estado.trabajos.length === 0 && <p>No tienes trabajos abiertos de estos tipos.</p>}
      {estado.tipo === 'ok' && estado.trabajos.length > 0 && (
        <ul className="lista-limpia">
          {estado.trabajos.map((t) => (
            <li key={t.id} className="bloque" aria-label={`Trabajo ${codigoTrabajo(t.id)}`}>
              <strong><span className="mono">{codigoTrabajo(t.id)}</span> · {nombreTipo(t.tipo)}</strong>
              {t.sinTecnico && <> <Insignia tono="neutra">Sin técnico asignado</Insignia></>}
              {(t.cliente || t.centro) && <p className="suave">{[t.cliente, t.centro].filter(Boolean).join(' · ')}</p>}
              <p><EnlaceTerminar className="boton" usuarioId={usuarioId} trabajo={t} /></p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
