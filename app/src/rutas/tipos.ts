import type { IconoDeMenu } from '../componentes/ui/IconoMenu'
// Cómo declara una pantalla su ruta (y, si va en el menú, su enlace). Cada pantalla tiene su fichero en
// app/src/rutas/<pantalla>.tsx con `export const rutas: RutaPantalla[]`; registro.ts los recoge todos
// solos (import.meta.glob), así que añadir una pantalla no toca App.tsx, Marco.tsx ni otra pantalla.
import type { ReactNode } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'

export type ContextoRuta = { cliente: SupabaseClient; perfil: Perfil }

/** Quién ve el enlace del menú. */
/** 'campo': técnico y administración (trabajo de campo, ver haceDeTecnico). */
export type ParaQuien = 'oficina' | 'tecnico' | 'no_tecnico' | 'todos' | 'campo' | 'campo_o_oficina_pc'

/** Apartados del menú lateral del PC, en este orden (encargo 1 de la estructura, 16/12/2026). */
export type GrupoMenu = 'planificar' | 'seguir' | 'facturar' | 'configurar'

/** Dónde sale el enlace: 'pc' solo en el menú lateral de la oficina en el PC; 'movil' solo fuera de él (móvil o barra
 *  del técnico). Sin `donde`, en los dos. Solo decide si se ve el enlace: la ruta sigue respondiendo en los dos. */
export type DondeMenu = 'pc' | 'movil'

export type RutaPantalla = {
  /** Ruta relativa a la raíz, sin barra inicial. '' es la de inicio (ruta índice). */
  ruta: string
  elemento: (c: ContextoRuta) => ReactNode
  /** Enlace en la cabecera; `orden` decide la posición (de menor a mayor). */
  menu?: {
    texto: string; orden: number; para: ParaQuien; icono?: IconoDeMenu
    /** Nota breve de qué es la pantalla: se ve al pasar el ratón o al llegar con el teclado. */
    ayuda?: string
    /** #374 (PC B-2): apartado del menú lateral del PC. Sin grupo, arriba (Inicio). En el móvil no se ve. */
    grupo?: GrupoMenu
    donde?: DondeMenu
    /** Texto en el menú lateral del PC, si es distinto (p. ej. «Rutas» en el PC y «Ruta del día» en el móvil). */
    textoPc?: string
    /** Otras direcciones (prefijos) en las que este enlace sale marcado: p. ej. «Rutas» también en /salidas. */
    activaTambien?: string[]
  }
}
