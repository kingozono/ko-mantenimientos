-- ---------------------------------------------------------------------------
-- Vuelta atrás de 20261222110000_plan_centros.sql (plan multicentro, fase 1, propuesta del 22/12/2026).
--
-- REHÚSA si `plan_centros` tiene CUALQUIER fila, vigente o ya dada de baja: esa tabla es el historial de qué centros
-- cubrió cada plan y cuándo, y la regla del proyecto es que nada se borra. Solo se puede volver atrás mientras la tabla
-- esté vacía (por ejemplo, justo después de aplicarla y antes de usarla). Si ya se ha usado, la marcha atrás no es esta
-- vuelta: se decide aparte con administración (corrección hacia delante).
-- Corrige el P1-2 del dictamen NO APROBABLE sobre 82e8ffb: antes solo miraba las filas vigentes y borraba el histórico.
-- La migración no redefinió ninguna función existente: no hay nada que restaurar. planes, plan_equipos, trabajos,
-- paradas y eventos no cambian.
-- Todo va en UNA sola sentencia (un bloque DO): primero BLOQUEA plan_centros (ACCESS EXCLUSIVE), después la cuenta y,
-- solo si está vacía, la elimina. Mientras dura el bloqueo nadie puede añadir una cobertura: un alta en curso sin
-- confirmar hace esperar a la vuelta y, al confirmarse, la vuelta la ve y se niega. Si se niega, no se ha quitado nada
-- (el bloque es atómico) y el último error es el rechazo, que el ensayo comprueba por su texto.
-- Ensayo: supabase/vueltas/ensayo_vuelta_20261222110000.sql (secuencial) y E14 de scripts/ensayo_concurrencia.py
-- (un alta sin confirmar mientras se lanza la vuelta).

do $$
declare v_vigentes integer; v_baja integer;
begin
  -- 1. Bloqueo antes de contar: no puede colarse ninguna cobertura entre la comprobación y la eliminación.
  lock table public.plan_centros in access exclusive mode;
  -- 2. Con el bloqueo ya tomado, la cuenta ve todo lo confirmado (incluida un alta que estuviera en curso).
  select count(*) filter (where baja_en is null), count(*) filter (where baja_en is not null)
    into v_vigentes, v_baja
    from public.plan_centros;
  if v_vigentes + v_baja > 0 then
    raise exception 'No se vuelve atrás: plan_centros tiene % fila(s) (% vigente(s) y % de baja) y es historial que no se borra. Solo se puede deshacer con la tabla vacía; si ya se usó, hay que decidir con administración una corrección hacia delante',
      v_vigentes + v_baja, v_vigentes, v_baja
      using errcode = 'restrict_violation';
  end if;
  -- 3. Vacía y bloqueada: se elimina dentro de la misma sentencia.
  drop function public.fn_plan_centro_quitar(uuid, text, bigint, text, uuid, text);
  drop function public.fn_plan_centro_anadir(uuid, text, bigint, text, uuid, text);
  drop view public.v_plan_centros;
  drop trigger plan_centros_coherente on public.plan_centros;
  drop function public.fn_plan_centros_coherente();
  drop table public.plan_centros;
end $$;
