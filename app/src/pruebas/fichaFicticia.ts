// Plan ficticio 9001-01-01 para la ficha: AL DÍA, con un trabajo abierto de 2 equipos terminados
// en taller y un conflicto abierto. Sin datos reales.
export function tablasFicha() {
  return {
    planes: [{
      id: '9001-01-01', periodicidad_meses: 12, nivel_periodicidad: 'CONFIRMADO', situacion: 'ACTIVO', reclama: false,
      fecha_programada: null, nivel_detalle: 'CANTIDAD', cantidad_prevista: 2, descripcion_equipos: 'Generador ficticio',
      donde_se_hace: 'TALLER', notas: null,
      centros: { nombre: 'Centro ficticio 01', direccion: 'Calle Ficticia 1', codigo_postal: '00001', poblacion: 'Municipio ficticio',
        telefono: null, contacto: null, clientes: { nombre: 'Cliente ficticio 9001', codigo_erp: '9001' } },
    }],
    v_vencimientos: [{
      plan_id: '9001-01-01', estado: 'AL DÍA', prioridad: 'P4', vencimiento: '2027-03-01', dias: 91,
      ultimo_servicio_vigente: '2026-03-01', periodicidad_aplicada: 12, periodicidad_origen: 'PLAN',
    }],
    v_trabajos_progreso: [
      { trabajo_id: 11, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', nivel_detalle: 'CANTIDAD',
        alcance_vigente: 2, terminados: 2, pendientes: 0, pendientes_entrega: 2, entregados: 0, completo: true },
      { trabajo_id: 3, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'CERRADO', nivel_detalle: 'CANTIDAD',
        alcance_vigente: 2, terminados: 2, pendientes: 0, pendientes_entrega: 0, entregados: 2, completo: true },
    ],
    trabajos: [
      { id: 11, plan_id: '9001-01-01', donde_se_hace: 'TALLER' },
      { id: 3, plan_id: '9001-01-01', donde_se_hace: 'TALLER' },
    ],
    trabajo_equipos: [
      { id: 21, trabajo_id: 11, equipo_id: null, cantidad: 2, situacion: 'TERMINADO', anulado: false },
      { id: 22, trabajo_id: 11, equipo_id: null, cantidad: 1, situacion: 'EN_TALLER', anulado: true },
      { id: 5, trabajo_id: 3, equipo_id: null, cantidad: 2, situacion: 'ENTREGADO', anulado: false },
    ],
    servicios: [
      { id: 1, plan_id: '9001-01-01', trabajo_id: 3, tipo: 'MANTENIMIENTO', resultado: 'REALIZADO', fecha: '2026-03-01',
        origen: 'APP', anulado: false, revisar: false, notas: null },
      { id: 2, plan_id: '9001-01-01', trabajo_id: null, tipo: 'MANTENIMIENTO', resultado: 'REALIZADO', fecha: '2025-03-01',
        origen: 'MIGRACION', anulado: true, revisar: false, notas: 'Fila ficticia' },
    ],
    eventos: [
      { id: 101, tipo: 'trabajo_abrir', tabla: 'trabajos', registro_id: '11', datos: { plan_id: '9001-01-01' }, origen: 'OFICINA',
        ocurrido_en: '2026-11-20T09:00:00Z', registrado_en: '2026-11-20T09:00:00Z' },
      { id: 102, tipo: 'trabajo_equipo_terminar', tabla: 'trabajo_equipos', registro_id: '21', datos: { trabajo_id: 11 }, origen: 'MOVIL',
        ocurrido_en: '2026-11-25T10:00:00Z', registrado_en: '2026-11-25T12:00:00Z' },
      { id: 103, tipo: 'rectificar', tabla: 'trabajos', registro_id: '11', datos: { trabajo_id: 11 }, origen: 'OFICINA',
        ocurrido_en: '2026-11-26T08:00:00Z', registrado_en: '2026-11-26T08:00:00Z' },
      // Entrega de este plan: la función guarda en registro_id el número de filas (2), no el trabajo.
      { id: 104, tipo: 'trabajo_entregar', tabla: 'trabajos', registro_id: '2', datos: { trabajo_id: 3, filas: 2 }, origen: 'MOVIL',
        ocurrido_en: '2026-03-01T12:00:00Z', registrado_en: '2026-03-01T12:00:00Z' },
      // Entrega de OTRO plan cuyo número de filas (11) coincide con un trabajo de este plan: no es de aquí.
      { id: 998, tipo: 'trabajo_entregar', tabla: 'trabajos', registro_id: '11', datos: { trabajo_id: 77, filas: 11 }, origen: 'MOVIL',
        ocurrido_en: '2026-11-28T08:00:00Z', registrado_en: '2026-11-28T08:00:00Z' },
      { id: 999, tipo: 'trabajo_abrir', tabla: 'trabajos', registro_id: '77', datos: { plan_id: '9001-02-01' }, origen: 'OFICINA',
        ocurrido_en: '2026-11-27T08:00:00Z', registrado_en: '2026-11-27T08:00:00Z' },
    ],
    v_conflictos_abiertos: [{
      conflicto_id: 7, trabajo_id: 11, plan_id: '9001-01-01', motivo: 'RECTIFICADO', operacion_movil: 'trabajo_equipo_terminar',
      datos_movil: { trabajo_equipo_id: 22, fecha: '2026-11-25' }, hecho_en_movil: '2026-11-25T10:00:00Z',
      recibido_en: '2026-11-26T09:00:00Z', motivo_rectificacion: 'Equipo duplicado', rectificado_en: '2026-11-26T08:00:00Z',
      creado_en: '2026-11-26T09:00:00Z',
    }],
  }
}
