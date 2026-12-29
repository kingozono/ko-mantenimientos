// Cronología de la ficha del trabajo: textos llanos y agrupación por día. Solo presentación, sin datos.
// Parte de los nombres que ya usa la ficha del plan (lib/ficha.ts) y añade el resto de tipos que escribe la base
// (todas las llamadas a fn_evento_registrar e «insert into eventos» de supabase/migrations a 23/12/2026).
import { nombreEvento, type Evento } from './ficha'

const TEXTO: Record<string, string> = {
  // El trabajo
  trabajo_terminar: 'Trabajo terminado',
  trabajo_recibir: 'Entrada en el taller',
  trabajo_asignar: 'Técnico asignado',
  trabajo_urgencia: 'Cambio de urgencia',
  trabajo_no_realizado: 'Visita sin realizar el trabajo',
  trabajo_trasladar: 'Equipos pasados a otro trabajo',
  recepcion_directa: 'Recepción directa en el taller',
  trabajo_remoto_cargo: 'Cargo de la asistencia remota decidido',
  trabajo_equipo_diagnosticar: 'Diagnóstico de un equipo',
  trabajo_pieza_marcar: 'Pieza cambiada anotada',
  trabajo_pieza_quitar: 'Pieza cambiada retirada de la lista',
  trabajo_pieza_revisar: 'Piezas cambiadas revisadas',
  justificante_registrar: 'Justificante guardado',
  foto_registrar: 'Foto guardada',
  // Pedido y albarán
  pedido_lineas_guardar: 'Líneas del pedido guardadas',
  pedido_borrador_guardar: 'Borrador del pedido guardado',
  pedidos_preparar: 'Pedido preparado para el ERP',
  pedidos_confirmar_revision: 'Revisión del pedido confirmada',
  pedidos_marcar_importado: 'Pedido marcado como importado en el ERP',
  pedidos_retirar: 'Pedido retirado',
  albaranes_importar: 'Albaranes importados',
  albaran_asignar_plan: 'Plan asignado a un albarán',
  albaran_sin_servicio: 'Albarán anotado sin servicio',
  albaran_lineas_huella_ambigua: 'Líneas de albarán por revisar',
  // Visitas, salidas y transporte
  parada_resuelta: 'Visita resuelta',
  parada_posponer: 'Visita pospuesta',
  parada_cambiar_hora: 'Cambio de hora de la visita',
  visita_avisar: 'Cliente avisado de la visita',
  parada_quitar_de_ruta: 'Visita quitada de la ruta',
  salida_cerrar: 'Salida cerrada',
  salida_reordenar: 'Orden de la ruta cambiado',
  transporte_prever: 'Transporte previsto',
  transporte_enviar: 'Envío por transporte',
  transporte_estado: 'Cambio de estado del transporte',
  transporte_llegada: 'Llegada del transporte',
  // Equipos, avisos, planes y centro
  equipo_baja: 'Equipo dado de baja',
  equipo_alta_de_nuevo: 'Equipo dado de alta de nuevo',
  equipo_revision_resolver: 'Revisión de un equipo resuelta',
  equipos_detectar_duplicados: 'Búsqueda de equipos duplicados',
  aviso_registrar: 'Aviso registrado',
  aviso_editar: 'Aviso modificado',
  aviso_cerrar: 'Aviso cerrado',
  aviso_presupuesto_enviado: 'Presupuesto del aviso enviado',
  plan_crear_desde_trabajo: 'Plan creado desde el trabajo',
  plan_cobertura: 'Cobertura del plan cambiada',
  plan_tecnico_habitual: 'Técnico habitual del plan cambiado',
  centro_notas_guardar: 'Notas del centro guardadas',
  correccion_proponer: 'Corrección de datos propuesta',
  correccion_decidir: 'Corrección de datos decidida',
  plano_activar: 'Plano del centro guardado',
  plano_retirar: 'Plano del centro retirado',
  planes_borrador_crear: 'Borrador de fechas creado',
  planes_borrador_anadir: 'Planes añadidos al borrador de fechas',
  planes_borrador_cambiar: 'Borrador de fechas modificado',
  planes_borrador_quitar: 'Planes quitados del borrador de fechas',
  planes_borrador_descartar: 'Borrador de fechas descartado',
  planes_borrador_autorizar: 'Cambios de fecha autorizados',
  planes_borrador_deshacer: 'Cambios de fecha deshechos',
  dato_crear: 'Dato creado',
  dato_editar: 'Dato modificado',
  // Catálogos y ajustes (no son de un trabajo; están por si alguno llegara)
  articulo_guardar: 'Artículo guardado',
  articulos_importar: 'Artículos importados',
  tipo_servicio_guardar: 'Tipo de servicio guardado',
  calendario_anadir: 'Días añadidos al calendario laboral', calendario_quitar: 'Días quitados del calendario laboral',
  familia_articulos_guardar: 'Familia de artículos guardada',
  grupo_articulos_guardar: 'Grupo/modelo de artículos guardado',
  familias_articulos_convertir: 'Familias de artículos creadas a partir de sus textos',
  modelo_cobertura_definida: 'Cobertura del modelo definida',
  modelo_cobertura_caducada: 'Hay que volver a revisar la cobertura del modelo',
  modelo_familia_guardar: 'Familia del modelo cambiada',
  cobertura_guardar: 'Cobertura guardada',
  tarifa_guardar: 'Tarifa SAT cambiada',
  tarifa_grupo_guardar: 'Grupo de la tarifa guardado',
  tarifa_concepto_guardar: 'Precio sin modelo guardado',
  plan_precios_guardar: 'Precios pactados cambiados',
  viaje_revisar: 'Viaje de más revisado',
  modelo_piezas_guardar: 'Piezas del modelo guardadas',
  modelo_check_guardar: 'Check del técnico guardado',
  modelo_check_copiar: 'Check del técnico copiado de otro modelo',
  ajuste_tecnico_predeterminado: 'Técnico predeterminado cambiado',
  fichaje_ajustes_guardar: 'Ajustes de jornada guardados',
  fichaje_persona_guardar: 'Datos de jornada guardados',
  MIGRACION_SERVICIO_REACTIVADO: 'Servicio del Excel recuperado',
}

/** Lo que se lee cuando llega un tipo que esta versión de la app aún no conoce: nunca el nombre técnico. */
export const EVENTO_DESCONOCIDO = 'Otra anotación del trabajo'

export function textoEvento(tipo: string): string {
  if (Object.hasOwn(TEXTO, tipo)) return TEXTO[tipo]
  const ya = nombreEvento(tipo)
  return typeof ya === 'string' && ya !== tipo ? ya : EVENTO_DESCONOCIDO
}

const ORIGEN: Record<string, string> = { OFICINA: 'oficina', MOVIL: 'móvil', SISTEMA: 'automático', MIGRACION: 'cargado del Excel' }
export const origenEvento = (origen: string) => ORIGEN[origen] ?? 'otro origen'

const ZONA = { timeZone: 'Europe/Madrid' } as const
const dia = (iso: string) => new Intl.DateTimeFormat('en-CA', { ...ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
export const horaEvento = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { ...ZONA, hour: '2-digit', minute: '2-digit' })

export type DiaCronologia = { clave: string; titulo: string; eventos: Evento[] }

/** Agrupa por día de Madrid, en el orden en que llegan (de más reciente a más antiguo). */
export function agruparPorDia(eventos: Evento[]): DiaCronologia[] {
  const dias: DiaCronologia[] = []
  for (const e of eventos) {
    const clave = dia(e.ocurrido_en)
    let d = dias.find((x) => x.clave === clave)
    if (!d) {
      const t = new Date(e.ocurrido_en).toLocaleDateString('es-ES', { ...ZONA, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      d = { clave, titulo: t.charAt(0).toUpperCase() + t.slice(1), eventos: [] }
      dias.push(d)
    }
    d.eventos.push(e)
  }
  return dias
}

/** Días naturales (de Madrid) entre dos fechas; nunca negativo. */
export function diasEntre(desde: string, hasta: string | Date): number {
  const n = (Date.parse(dia(typeof hasta === 'string' ? hasta : hasta.toISOString())) - Date.parse(dia(desde))) / 86_400_000
  return Math.max(0, Math.round(n))
}
