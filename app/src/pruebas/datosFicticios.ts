// Datos maestros ficticios (solo el cliente 9001 y la zona 99) para las pantallas de edición (#109).
// Sin datos reales.
export const YO = '00000000-0000-4000-8000-000000000001'
const OTRA = '00000000-0000-4000-8000-000000000003'
const cli = (id: number, codigo_erp: string, nombre: string) => ({ id, codigo_erp, nombre, nombre_comercial: null, nif: null, notas: null, activo: true, baja_en: null })

export function tablasDatos() {
  const clientes = [cli(1, '9001', 'Cliente ficticio 9001')]
  const centro = (id: number, cliente_id: number, numero: string, nombre: string, telefono: string | null) => ({
    id, cliente_id, numero, nombre, direccion: `Calle Ficticia ${id}`, codigo_postal: '00001', poblacion: 'Municipio ficticio',
    provincia: 'Provincia ficticia', zona_codigo: '99.01', zona_estado: 'CONFIRMADA', estado_direccion: 'CONFIRMADA',
    contacto: 'Persona ficticia', telefono, email: null, activo: true, baja_en: null,
    clientes: { codigo_erp: clientes[cliente_id - 1].codigo_erp, nombre: clientes[cliente_id - 1].nombre },
  })
  return {
    clientes: clientes as Record<string, unknown>[],
    centros: [centro(1, 1, '01', 'Centro ficticio 01', '000000001'), centro(2, 1, '02', 'Centro ficticio 02', null),
      centro(3, 1, '03', 'Centro ficticio 03', null)] as Record<string, unknown>[],
    planes: [
      { id: '9001-01-01', centro_id: 1, periodicidad_meses: 12, nivel_periodicidad: 'CONFIRMADO', situacion: 'ACTIVO', reclama: false,
        validado: true, fecha_programada: null, nivel_detalle: 'CANTIDAD', cantidad_prevista: 3, descripcion_equipos: 'Tres generadores ficticios',
        donde_se_hace: 'TALLER', modalidad_sat: null, notas: null, activo: true, baja_en: null, centros: { nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } } },
    ] as Record<string, unknown>[],
    equipos: [
      { id: 501, centro_id: 1, modelo: 'Generador ficticio A', numero_serie: 'FIC-0001', donde_se_mantiene: 'TALLER', minutos_estimados: 30,
        activo: true, baja_en: null, centros: { nombre: 'Centro ficticio 01', numero: '01', clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio 9001' } } },
    ] as Record<string, unknown>[],
    zonas: [
      { codigo: '99', nombre: 'Provincia ficticia', codigo_padre: null, nivel: 1, codigos_postales: [], activo: true },
      { codigo: '99.01', nombre: 'Sector ficticio', codigo_padre: '99', nivel: 2, codigos_postales: ['00001', '00002'], activo: true },
    ] as Record<string, unknown>[],
    eventos: [
      { id: 1, tipo: 'dato_editar', tabla: 'centros', registro_id: '1', autor: OTRA, registrado_en: '2026-11-30T10:00:00Z',
        datos: { campos: { telefono: { antes: '000000000', despues: '000000001' } } } },
      { id: 2, tipo: 'correccion_decidir', tabla: 'correcciones_centro', registro_id: '7', autor: OTRA, registrado_en: '2026-11-30T11:00:00Z', datos: {} },
    ] as Record<string, unknown>[],
    correcciones_centro: [
      { id: 7, centro_id: 1, campo: 'direccion', valor: 'Calle Corregida 1', estado: 'PROPUESTA', autor: OTRA, creado_en: '2026-11-30T12:00:00Z' },
      { id: 8, centro_id: 2, campo: 'telefono', valor: '000000002', estado: 'ACEPTADA', autor: OTRA, creado_en: '2026-11-29T12:00:00Z' },
    ] as Record<string, unknown>[],
    usuarios: [{ id: OTRA, nombre: 'Administración ficticia', rol: 'administracion', activo: true }] as Record<string, unknown>[],
  }
}

/** Zonas ficticias para el árbol (#136): solo la provincia 99, sus zonas y subzonas (CP 0000x). */
export function zonasArbolFicticias(): Record<string, unknown>[] {
  const z = (codigo: string, nombre: string, cps: string[] = [], activo = true) => ({
    codigo, nombre, codigo_padre: codigo.includes('.') ? codigo.slice(0, codigo.lastIndexOf('.')) : null,
    nivel: codigo.split('.').length, codigos_postales: cps, activo,
  })
  return [
    z('99.02', 'Zona ficticia Sur'),
    z('99', 'Provincia ficticia'),
    z('99.01', 'Zona ficticia Norte', ['00001']),
    z('99.01.02', 'Subzona ficticia Ría', ['00003', '00004']),
    z('99.01.01', 'Subzona ficticia Valle', ['00001', '00002']),
    z('99.02.01', 'Subzona ficticia Costa', ['00009'], false),
  ]
}

/** Datos maestros con el árbol de zonas ficticio (para ver la pantalla). */
export const tablasZonasArbol = () => ({ ...tablasDatos(), zonas: zonasArbolFicticias() })
