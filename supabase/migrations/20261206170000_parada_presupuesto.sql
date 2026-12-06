-- KO-MTO · Acción propia «Presupuesto» en la parada (aprobada por administración el 06/12/2026).
-- Un aviso de presupuesto dejaba de ser una «Reparación» con una nota: ahora tiene su acción.
-- Solo amplía la lista de acciones admitidas; no cambia datos existentes ni permisos.

alter table public.paradas drop constraint paradas_accion_check;
alter table public.paradas add constraint paradas_accion_check
  check (accion in ('RECOGIDA', 'ENTREGA', 'MANTENIMIENTO_CENTRO', 'REPARACION', 'PRESUPUESTO'));
