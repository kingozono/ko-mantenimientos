// Configurar → Usuarios (encargo 1 de la estructura, 16/12/2026): la tabla `usuarios` tal como está, en solo lectura.
// Hoy solo guarda nombre, papel y si está activo: no se inventan columnas. Editar llega en el encargo 2.
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Insignia } from '../componentes/ui/Piezas'

export type UsuarioLista = { id: string; nombre: string; rol: string; activo: boolean }

const PAPEL: Record<string, string> = { administracion: 'Administración', oficina: 'Oficina', tecnico: 'Técnico' }
export const nombrePapel = (rol: string) => PAPEL[rol] ?? rol

export function Usuarios({ cliente }: { cliente: SupabaseClient }) {
  const [estado, setEstado] = useState<UsuarioLista[] | { error: string } | null>(null)
  useEffect(() => {
    let vivo = true
    cliente.from('usuarios').select('id, nombre, rol, activo').order('nombre')
      .then(({ data, error }) => { if (vivo) setEstado(error ? { error: error.message } : (data ?? []) as UsuarioLista[]) })
    return () => { vivo = false }
  }, [cliente])
  return (
    <section>
      <TituloSeccion etiqueta="Configurar" titulo="Usuarios" sub="Las cuentas de acceso, en solo lectura." />
      {estado === null ? <p className="suave">Cargando…</p>
        : 'error' in estado ? <p role="alert">No se pudieron leer los usuarios: {estado.error}</p>
        : estado.length === 0 ? <p className="suave">No hay usuarios que enseñar.</p>
        : (
          <table>
            <thead><tr><th>Nombre</th><th>Papel</th><th>Estado</th></tr></thead>
            <tbody>
              {estado.map((u) => (
                <tr key={u.id}>
                  <td>{u.nombre}</td>
                  <td>{nombrePapel(u.rol)}</td>
                  <td><Insignia tono={u.activo ? 'ok' : 'neutra'}>{u.activo ? 'Activo' : 'Inactivo'}</Insignia></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
    </section>
  )
}
