// Filas ficticias (cliente 9001, zonas 99.x) con la forma de v_centros_revisar (#40). Sin datos reales.
import type { CentroRevisar } from '../lib/centrosRevisar'

const base = { codigo_erp: '9001', cliente: 'Cliente ficticio 9001', poblacion: 'Municipio ficticio' }
export const CENTROS_REVISAR: CentroRevisar[] = [
  { ...base, centro_id: 3, numero: '03', centro: 'Centro ficticio 03', direccion: null, codigo_postal: null,
    estado_direccion: 'SIN DIRECCION', zona_codigo: null, zona_estado: null, motivos: ['SIN DIRECCION'], planes: ['9001-03-01'] },
  { ...base, centro_id: 1, numero: '01', centro: 'Centro ficticio 01', direccion: 'Calle Ficticia 1', codigo_postal: '99001',
    estado_direccion: 'POR CONFIRMAR', zona_codigo: '99.01.01', zona_estado: 'PROPUESTA',
    motivos: ['DIRECCION POR CONFIRMAR'], planes: ['9001-01-01', '9001-01-02'] },
  { ...base, centro_id: 2, numero: '02', centro: 'Centro ficticio 02', direccion: 'Calle Ficticia 2', codigo_postal: '99002',
    estado_direccion: 'CONFIRMADA', zona_codigo: '99.02', zona_estado: 'REVISAR', motivos: ['ZONA A REVISAR'], planes: ['9001-02-01'] },
  { ...base, centro_id: 4, numero: '04', centro: null, direccion: 'Calle Ficticia 4', codigo_postal: '99004',
    estado_direccion: 'REVISAR', zona_codigo: null, zona_estado: null, motivos: ['DIRECCION REVISAR', 'SIN ZONA'], planes: null },
]
