-- KO-MTO · Encargo #188 · Centros: horario y comentarios; clientes: Particular o Empresa.
-- Contrato aprobado por administración el 05/12/2026 (comentario en #188).
--   · centros.horario y centros.comentario_tecnico: los ve todo el mundo (técnico incluido).
--   · Comentario para administración: tabla aparte con RLS solo para oficina y administración; el técnico
--     no lo lee por ninguna vía (ni tabla, ni vista, ni función, ni historial).
--   · Escribe oficina o administración con fn_centro_notas_guardar (idempotente por clave, con historial).
--   · clientes.tipo: nulo = «Sin indicar»; obligatorio en las altas nuevas.

-- 1. Horario y comentario para el técnico: columnas de centros (las lee el técnico como el resto de la ficha)
alter table public.centros
  add column horario text,
  add column comentario_tecnico text,
  add constraint centros_horario_longitud check (char_length(horario) <= 1000),
  add constraint centros_comentario_tecnico_longitud check (char_length(comentario_tecnico) <= 1000);

-- 2. Tipo de cliente. Los existentes quedan sin indicar; no se rellena nada por suposición.
alter table public.clientes
  add column tipo text,
  add constraint clientes_tipo_valido check (tipo in ('PARTICULAR', 'EMPRESA'));

-- 3. Comentario para administración: fuera de `centros` para que el técnico no lo alcance.
create table public.centros_notas_oficina (
  centro_id                 bigint primary key references public.centros (id),
  comentario_administracion text check (char_length(comentario_administracion) <= 2000),
  actualizado_en            timestamptz not null default now(),
  actualizado_por           uuid references public.usuarios (id)
);
comment on table public.centros_notas_oficina is
  'Comentario interno de oficina y administración sobre un centro. El técnico no lo lee (RLS). Se escribe solo con fn_centro_notas_guardar.';
alter table public.centros_notas_oficina enable row level security;
revoke all on public.centros_notas_oficina from public, anon, authenticated;
grant select on public.centros_notas_oficina to authenticated;
create policy oficina_lee on public.centros_notas_oficina for select to authenticated
  using ((select public.fn_es_oficina()));

-- 4. Escritura: oficina y administración. null = no tocar; texto vacío = borrar el comentario.
create function public.fn_centro_notas_guardar(
  p_clave uuid, p_centro_id bigint,
  p_horario text default null, p_comentario_tecnico text default null, p_comentario_administracion text default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_quien record;
  v_evento public.eventos;
  v_centro public.centros;
  v_notas public.centros_notas_oficina;
  v_huella text := md5(jsonb_build_array('centro_notas_guardar', p_centro_id, p_horario,
                       p_comentario_tecnico, p_comentario_administracion)::text);
  v_horario text;
  v_tecnico text;
  v_admin text;
  v_campos jsonb := '{}'::jsonb;
begin
  select * into v_quien from public.fn_autor_rol(null);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Perfil sin permiso para guardar las notas del centro';
  end if;
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  if p_horario is null and p_comentario_tecnico is null and p_comentario_administracion is null then
    raise exception 'No hay nada que guardar';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('centro_notas_guardar|' || p_clave::text, 0));
  select * into v_evento from public.eventos where clave_operacion = p_clave;
  if found then
    if v_evento.tipo is distinct from 'centro_notas_guardar'
       or v_evento.registro_id is distinct from p_centro_id::text
       or v_evento.autor is distinct from v_quien.autor
       or v_evento.datos ->> 'peticion' is distinct from v_huella then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return;
  end if;

  select * into v_centro from public.centros where id = p_centro_id for update;
  if not found then raise exception 'El centro no existe'; end if;
  select * into v_notas from public.centros_notas_oficina where centro_id = p_centro_id for update;

  -- Los textos se guardan sin espacios sobrantes; vacío = sin comentario.
  v_horario := case when p_horario is null then v_centro.horario else nullif(btrim(p_horario), '') end;
  v_tecnico := case when p_comentario_tecnico is null then v_centro.comentario_tecnico else nullif(btrim(p_comentario_tecnico), '') end;
  v_admin   := case when p_comentario_administracion is null then v_notas.comentario_administracion
                    else nullif(btrim(p_comentario_administracion), '') end;

  if v_horario is distinct from v_centro.horario then
    v_campos := v_campos || jsonb_build_object('horario', jsonb_build_object('antes', v_centro.horario, 'despues', v_horario));
  end if;
  if v_tecnico is distinct from v_centro.comentario_tecnico then
    v_campos := v_campos || jsonb_build_object('comentario_tecnico', jsonb_build_object('antes', v_centro.comentario_tecnico, 'despues', v_tecnico));
  end if;
  if v_admin is distinct from v_notas.comentario_administracion then
    v_campos := v_campos || jsonb_build_object('comentario_administracion', jsonb_build_object('antes', v_notas.comentario_administracion, 'despues', v_admin));
  end if;
  -- Sin cambios también se registra el evento (campos vacíos): la clave queda usada y no admite otros datos.

  if v_campos ? 'horario' or v_campos ? 'comentario_tecnico' then
    update public.centros set horario = v_horario, comentario_tecnico = v_tecnico where id = p_centro_id;
  end if;
  if v_campos ? 'comentario_administracion' then
    insert into public.centros_notas_oficina (centro_id, comentario_administracion, actualizado_en, actualizado_por)
    values (p_centro_id, v_admin, now(), v_quien.autor)
    on conflict (centro_id) do update
      set comentario_administracion = excluded.comentario_administracion,
          actualizado_en = excluded.actualizado_en, actualizado_por = excluded.actualizado_por;
  end if;

  perform public.fn_evento_registrar(p_clave, 'centro_notas_guardar', 'centros', p_centro_id::text,
    jsonb_build_object('centro_id', p_centro_id, 'campos', v_campos, 'peticion', v_huella), 'OFICINA', v_quien.autor);
end;
$$;
revoke all on function public.fn_centro_notas_guardar(uuid, bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.fn_centro_notas_guardar(uuid, bigint, text, text, text) to authenticated;

-- 5. Datos maestros (administración): horario y comentario del técnico en centros; tipo en clientes.
--    La lista de columnas es compartida con otros encargos: se inserta solo lo nuestro (como #170).
do $$
declare
  v_def text := pg_get_functiondef('public.fn_dato_columnas(text,boolean)'::regprocedure);
begin
  if position('''nombre_comercial'', ''nif'', ''notas'', ''activo''' in v_def) = 0
     or position('''email'', ''activo'', ''telefono_movil''' in v_def) = 0 then
    raise exception 'La lista de datos maestros cambió. Revisa las columnas de clientes y centros';
  end if;
  v_def := replace(v_def, '''nombre_comercial'', ''nif'', ''notas'', ''activo''',
                          '''nombre_comercial'', ''nif'', ''notas'', ''activo'', ''tipo''');
  v_def := replace(v_def, '''email'', ''activo'', ''telefono_movil''',
                          '''email'', ''activo'', ''telefono_movil'', ''horario'', ''comentario_tecnico''');
  execute v_def;
end;
$$;

-- 6. Alta de un cliente: el tipo es obligatorio (Particular o Empresa). Editar sigue admitiendo cambiarlo.
do $$
declare
  v_def text := pg_get_functiondef('public.fn_dato_crear(uuid,text,jsonb,uuid,text)'::regprocedure);
  v_ancla constant text := E'  -- Comprobaciones propias de cada tabla\n';
begin
  if position(v_ancla in v_def) = 0 then
    raise exception 'fn_dato_crear cambió. Revisa dónde exigir el tipo de cliente';
  end if;
  execute replace(v_def, v_ancla, v_ancla
    || E'  if p_tabla = \'clientes\' and coalesce(v_datos ->> \'tipo\', \'\') not in (\'PARTICULAR\', \'EMPRESA\') then\n'
    || E'    raise exception \'Indica si el cliente es Particular o Empresa\';\n'
    || E'  end if;\n');
end;
$$;
