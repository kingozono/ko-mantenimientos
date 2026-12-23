// Datos maestros: los campos de cada ficha, agrupados por sentido (administración, 23/12/2026, sobre la ficha del centro). [C-PC]
// Solo ordena lo que ya se enseñaba: ningún campo desaparece. El que no esté en un grupo sale en «Otros datos».
import type { Campo, Tabla } from '../../lib/datosMaestros'

type Grupo = { titulo: string; clase: string; campos: string[] }
const ESTADO: Grupo = { titulo: 'Estado', clase: 'grupo-estado', campos: ['activo'] }

const GRUPOS: Record<Exclude<Tabla, 'planes'>, Grupo[]> = {
  clientes: [
    { titulo: 'Identificación', clase: 'grupo-identificacion', campos: ['codigo_erp', 'nombre', 'nombre_comercial', 'nif', 'tipo'] },
    { titulo: 'Notas', clase: 'grupo-notas', campos: ['notas'] },
    ESTADO,
  ],
  centros: [
    { titulo: 'Identificación', clase: 'grupo-identificacion', campos: ['cliente_id', 'numero', 'nombre'] },
    { titulo: 'Dirección y zona', clase: 'grupo-direccion', campos: ['direccion', 'codigo_postal', 'poblacion', 'provincia', 'zona_codigo', 'zona_estado', 'estado_direccion'] },
    { titulo: 'Contacto', clase: 'grupo-contacto', campos: ['contacto', 'telefono', 'telefono_movil', 'email'] },
    { titulo: 'Para el técnico', clase: 'grupo-tecnico', campos: ['ubicacion_equipos'] },
    ESTADO,
  ],
  equipos: [
    { titulo: 'Equipo', clase: 'grupo-identificacion', campos: ['centro_id', 'modelo', 'numero_serie'] },
    { titulo: 'Mantenimiento', clase: 'grupo-servicio', campos: ['donde_se_mantiene', 'minutos_estimados'] },
    ESTADO,
  ],
  modelos_equipos: [{ titulo: 'Modelo', clase: 'grupo-identificacion', campos: ['nombre'] }, ESTADO],
  zonas: [{ titulo: 'Zona', clase: 'grupo-identificacion', campos: ['codigo', 'nombre', 'codigos_postales'] }, ESTADO],
}

/** #340: grupos de la ficha del plan (también en su alta desde el 23/12, con su ID delante). */
const GRUPOS_PLAN: Grupo[] = [
  { titulo: 'Identificación', clase: 'grupo-identificacion', campos: ['id', 'centro_id'] },
  { titulo: 'Planificación', clase: 'grupo-planificacion', campos: ['situacion', 'periodicidad_meses', 'nivel_periodicidad', 'fecha_programada'] },
  { titulo: 'Estado', clase: 'grupo-estado', campos: ['activo', 'reclama', 'validado'] },
  { titulo: 'Servicio', clase: 'grupo-servicio', campos: ['modalidad_sat', 'donde_se_hace'] },
  { titulo: 'Equipos previstos', clase: 'grupo-equipos', campos: ['nivel_detalle', 'cantidad_prevista', 'descripcion_equipos'] },
  { titulo: 'Notas', clase: 'grupo-notas', campos: ['notas'] },
]

export type GrupoCampos = { titulo: string; clase: string; campos: Campo[] }

/** Los campos de `tabla` en sus grupos, sin grupos vacíos. Un campo sin grupo va en «Otros datos», antes de «Estado» si es el último. */
export function gruposCampos(tabla: Tabla, campos: Campo[]): GrupoCampos[] {
  const def = tabla === 'planes' ? GRUPOS_PLAN : GRUPOS[tabla]
  const por = new Map(campos.map((c) => [c.nombre, c]))
  const usados = new Set(def.flatMap((g) => g.campos))
  const grupos = def.map((g) => ({ ...g, campos: g.campos.map((n) => por.get(n)).filter((c): c is Campo => !!c) })).filter((g) => g.campos.length > 0)
  const resto = campos.filter((c) => !usados.has(c.nombre))
  if (resto.length === 0) return grupos
  const otros = { titulo: 'Otros datos', clase: 'grupo-otros', campos: resto }
  return grupos.at(-1)?.clase === 'grupo-estado' ? [...grupos.slice(0, -1), otros, grupos.at(-1)!] : [...grupos, otros]
}
