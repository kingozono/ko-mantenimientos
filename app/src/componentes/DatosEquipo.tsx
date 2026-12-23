// «Datos y configuración» de la ficha única del equipo (23/12/2026): el formulario de Datos → Equipos (modelo, número de
// serie, dónde se mantiene, minutos estimados) y la configuración de referencia, dentro de la ficha del equipo.
// La lectura, las validaciones y el guardado son los de Datos (lib/edicionDato, fn_dato_editar con su clave y sus «antes»);
// la referencia, la de ConfiguracionEquipo. Cambiar los datos y registrar la referencia: solo administración, como en Datos
// (la base de datos lo exige igualmente); la oficina los ve. Repositorio público: sin datos.
import { useRef } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { CampoDato } from './CampoDato'
import { ConfiguracionEquipo } from './ConfiguracionEquipo'
import { DEF, camposDe, mostrar } from '../lib/datosMaestros'
import { useCamposConModelos, useEdicionDato } from '../lib/edicionDato'

export function DatosEquipo({ cliente, perfil, equipoId, alGuardar }: {
  cliente: SupabaseClient; perfil: Perfil; equipoId: number
  /** Tras guardar los datos o una referencia: la ficha relee su cabecera y su historial. */
  alGuardar: () => void
}) {
  const admin = perfil.rol === 'administracion'
  const campos = useCamposConModelos(cliente, 'equipos', camposDe('equipos', false))
  const primera = useRef(true)
  const { carga, textos, setTextos, aviso, error, ocupado, guardar, deshacer } = useEdicionDato({
    cliente, perfil, tabla: 'equipos', registro: String(equipoId), campos,
    // La primera lectura es la de abrir el bloque; las siguientes (tras guardar o un cambio ajeno) cambian la ficha.
    alLeer: () => { if (primera.current) primera.current = false; else alGuardar() },
  })

  return (
    <section className="ficha-equipo-bloque ficha-equipo-datos" aria-label="Datos y configuración">
      <h2>Datos y configuración</h2>
      {aviso && <p className="aviso-linea" role="status">{aviso}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="ficha-equipo-datos-parte">
        <h3>Datos</h3>
        {carga.tipo === 'cargando' ? <p className="suave">Cargando…</p>
          : carga.tipo === 'no_existe' ? <p className="suave">No se encuentra este equipo en Datos.</p>
          : carga.tipo === 'error' ? <p className="error" role="alert">No se han podido leer los datos: {carga.mensaje}</p>
          : admin ? (
            <form onSubmit={(ev) => void guardar(ev)} aria-label="Editar equipo" className="form-dato">
              {campos.some((c) => c.obligatorio) && <p className="suave pequeno nota-obligatorio"><span className="obligatorio" aria-hidden="true">*</span> Obligatorio</p>}
              {campos.map((c) => (
                <CampoDato key={c.nombre} campo={c} valor={textos[c.nombre] ?? ''} desactivado={ocupado}
                  cambiar={(v) => setTextos((t) => ({ ...t, [c.nombre]: v }))} />
              ))}
              <div className="botones">
                <button type="submit" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar cambios'}</button>
                <button type="button" className="secundario" disabled={ocupado} onClick={deshacer}>Deshacer</button>
              </div>
              <p className="suave pequeno">Para dar de baja o volver a dar de alta el equipo, usa «Dar de baja» arriba.</p>
            </form>
          ) : (
            <>
              <dl className="datos-lectura">
                {DEF.equipos.campos.filter((c) => c.tipo !== 'referencia' && c.nombre !== 'activo').map((c) => (
                  <div key={c.nombre}><dt>{c.etiqueta}</dt><dd>{mostrar(c, carga.fila[c.nombre])}</dd></div>
                ))}
              </dl>
              <p className="suave pequeno">Estos datos los cambia administración.</p>
            </>
          )}
      </div>
      {/* El historial de la configuración va en el historial del equipo (no se repite aquí). */}
      <ConfiguracionEquipo cliente={cliente} equipoId={equipoId} admin={admin} conHistorial={false} alGuardar={alGuardar}
        titulo="Configuración de referencia" />
    </section>
  )
}
