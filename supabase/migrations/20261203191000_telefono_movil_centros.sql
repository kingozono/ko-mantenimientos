-- #170: móvil opcional del centro y auditado como el resto del contacto.
-- Ficha, llamadas y hoja de ruta leen centros y correcciones_centro directamente.
alter table public.centros
  add column telefono_movil text,
  add constraint centros_telefono_movil_longitud check (char_length(telefono_movil) <= 30);

alter table public.correcciones_centro
  drop constraint correcciones_centro_campo_check,
  add constraint correcciones_centro_campo_check
    check (campo in ('direccion', 'codigo_postal', 'poblacion', 'provincia', 'contacto', 'telefono', 'email', 'telefono_movil')),
  add constraint correcciones_centro_telefono_movil_longitud
    check (campo <> 'telefono_movil' or char_length(valor) <= 30);

-- La lista de columnas es compartida con otros encargos de datos maestros.
-- Insertar solo este campo mantiene los cambios de las otras tablas en cualquier orden de despliegue.
do $$
declare
  v_def text := pg_get_functiondef('public.fn_dato_columnas(text,boolean)'::regprocedure);
begin
  if position('''contacto'', ''telefono'', ''email'', ''activo''' in v_def) = 0 then
    raise exception 'La lista de datos maestros cambió. Revisa las columnas de centros';
  end if;
  execute replace(v_def, '''contacto'', ''telefono'', ''email'', ''activo''',
    '''contacto'', ''telefono'', ''email'', ''activo'', ''telefono_movil''');
end;
$$;

create or replace function public.fn_centro_registrar_correccion()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_campo text;
  v_nuevo text;
  v_autor uuid := coalesce(nullif(current_setting('komto.autor_aplicado', true), '')::uuid, auth.uid());
begin
  if v_autor is null then
    return new;
  end if;
  foreach v_campo in array array['direccion', 'codigo_postal', 'poblacion', 'provincia',
                                 'contacto', 'telefono', 'email', 'telefono_movil'] loop
    v_nuevo := to_jsonb(new) ->> v_campo;
    if v_nuevo is distinct from (to_jsonb(old) ->> v_campo) then
      update public.correcciones_centro set estado = 'SUSTITUIDA'
       where centro_id = new.id and campo = v_campo and estado = 'VIGENTE';
      insert into public.correcciones_centro (centro_id, campo, valor, procedencia, autor)
      values (new.id, v_campo, coalesce(v_nuevo, ''), 'MANUAL', v_autor);
    end if;
  end loop;
  return new;
end;
$$;
