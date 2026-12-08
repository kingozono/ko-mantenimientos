// Simulador del técnico (#271): escenario de demostración con datos FICTICIOS (cliente 9001), para la fecha
// de hoy. Se crea con las funciones reales del servidor (abrir, recoger, terminar), como lo haría la oficina.
// Repositorio público: sin datos reales.

export const TECNICO_SIMULADO = '00000000-0000-4000-8000-00000000a002'
export const OFICINA_SIMULADA = '00000000-0000-4000-8000-00000000a001'

const clave = (n: number) => `00000000-0000-4000-8000-0000000b${String(n).padStart(4, '0')}`

/** SQL del escenario para `hoy` (AAAA-MM-DD). Se ejecuta como propietario, antes de abrir la app. */
export function sqlEscenario(hoy: string): string {
  const of = `'${OFICINA_SIMULADA}'`
  const te = `'${TECNICO_SIMULADO}'`
  const d = `date '${hoy}'`
  return `
insert into auth.users(id, email) values (${of}, 'oficina.simulada@example.com'), (${te}, 'tecnico.simulado@example.com');
insert into public.usuarios(id, nombre, rol) values (${of}, 'Administración simulada', 'administracion'), (${te}, 'Técnico simulado', 'tecnico');
insert into public.clientes(codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros(cliente_id, numero, nombre, direccion, codigo_postal, poblacion, provincia, estado_direccion, contacto, telefono)
select c.id, x.n, 'Centro ficticio ' || x.n, 'Calle Ficticia ' || x.n::int, '00000', 'Pueblo ficticio', 'Provincia ficticia', 'CONFIRMADA', 'Contacto ficticio', '000 000 000'
  from public.clientes c cross join (values ('01'), ('02'), ('03'), ('04'), ('05')) x(n);
insert into public.planes(id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista, donde_se_hace)
select '9001-' || c.numero || '-01', c.id, 12,
       case c.numero when '03' then 'SIN_CANTIDAD' else 'CANTIDAD' end,
       case c.numero when '01' then 3 when '02' then 2 when '03' then null when '04' then 1 else 2 end,
       case c.numero when '03' then 'CENTRO' else 'TALLER' end
  from public.centros c;

-- Trabajos: 01 por recoger · 02 terminado en taller, para entregar · 03 en el centro · 04 por recoger (para posponer) · 05 en taller
select public.fn_trabajo_abrir('${clave(1)}', '9001-01-01', 'MANTENIMIENTO', 'CANTIDAD', 3, null, '{}', ${of}, 'OFICINA');
select public.fn_trabajo_abrir('${clave(2)}', '9001-02-01', 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}', ${of}, 'OFICINA');
select public.fn_trabajo_abrir('${clave(3)}', '9001-03-01', 'MANTENIMIENTO', 'SIN_CANTIDAD', null, null, '{}', ${of}, 'OFICINA');
select public.fn_trabajo_abrir('${clave(4)}', '9001-04-01', 'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}', ${of}, 'OFICINA');
select public.fn_trabajo_abrir('${clave(5)}', '9001-05-01', 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}', ${of}, 'OFICINA');
select public.fn_trabajo_recoger('${clave(12)}', (select id from public.trabajos where plan_id = '9001-02-01'), ${d} - 7, ${of}, 'OFICINA');
select public.fn_trabajo_recoger('${clave(15)}', (select id from public.trabajos where plan_id = '9001-05-01'), ${d} - 3, ${of}, 'OFICINA');
select public.fn_trabajo_equipo_terminar('${clave(22)}', te.id, ${d} - 2, te.cantidad, ${of}, 'OFICINA')
  from public.trabajo_equipos te join public.trabajos t on t.id = te.trabajo_id where t.plan_id = '9001-02-01';

-- Salida de hoy del técnico simulado, confirmada, con cuatro paradas
insert into public.salidas(fecha, tecnico_id, estado, notas, creado_por) values (${d}, ${te}, 'CONFIRMADA', 'Salida de demostración (datos ficticios)', ${of});
insert into public.paradas(salida_id, plan_id, trabajo_id, orden, accion, confirmacion)
select s.id, t.plan_id, t.id, x.orden, x.accion, 'CONFIRMADA'
  from public.salidas s
  cross join (values ('9001-01-01', 1, 'RECOGIDA'), ('9001-02-01', 2, 'ENTREGA'), ('9001-03-01', 3, 'MANTENIMIENTO_CENTRO'), ('9001-04-01', 4, 'RECOGIDA')) x(plan_id, orden, accion)
  join public.trabajos t on t.plan_id = x.plan_id;
`
}
