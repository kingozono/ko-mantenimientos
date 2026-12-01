// Cómo declara una pantalla su ruta (y, si va en el menú, su enlace). Cada pantalla tiene su fichero en
// app/src/rutas/<pantalla>.tsx con `export const rutas: RutaPantalla[]`; registro.ts los recoge todos
// solos (import.meta.glob), así que añadir una pantalla no toca App.tsx, Marco.tsx ni otra pantalla.
import type { ReactNode } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import type { NombreIcono } from '../componentes/ui/Icono'

export type ContextoRuta = { cliente: SupabaseClient; perfil: Perfil }

/** Quién ve el enlace del menú. */
export type ParaQuien = 'oficina' | 'tecnico' | 'no_tecnico' | 'todos'

export type RutaPantalla = {
  /** Ruta relativa a la raíz, sin barra inicial. '' es la de inicio (ruta índice). */
  ruta: string
  elemento: (c: ContextoRuta) => ReactNode
  /** Enlace en la cabecera; `orden` decide la posición (de menor a mayor). */
  menu?: {
    texto: string; orden: number; para: ParaQuien; icono?: NombreIcono
    /** Nota breve de qué es la pantalla: se ve al pasar el ratón o al llegar con el teclado. */
    ayuda?: string
  }
}
