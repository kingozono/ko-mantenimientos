-- KO-MTO · Encargo #27 (PR #91, postura A de administración): una parada aplazada tiene como mucho
-- una visita nueva. Dos sesiones que aplazan a la vez la misma parada no pueden crear dos visitas:
-- la segunda inserción falla con 23505 y la app reutiliza la que ya existe.
-- Repositorio público: sin datos.

create unique index paradas_parada_origen_unica_idx
  on public.paradas (parada_origen_id) where parada_origen_id is not null;

-- El índice único cubre las búsquedas por parada_origen_id: el índice simple sobra.
drop index public.paradas_parada_origen_id_idx;
