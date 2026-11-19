-- =============================================================
-- Mi Tienda · tabla para sincronizar entre equipos
-- Pega TODO este texto en Supabase > SQL Editor > New query > Run
-- =============================================================
create table if not exists public.registros (
  tienda      uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  coleccion   text        not null,
  id          text        not null,
  datos       jsonb       not null default '{}'::jsonb,
  borrado     boolean     not null default false,
  actualizado timestamptz not null default clock_timestamp(),
  primary key (tienda, coleccion, id)
);
create index if not exists registros_sync on public.registros (tienda, actualizado);

-- Cada cuenta solo puede ver y cambiar sus propios datos
alter table public.registros enable row level security;
drop policy if exists "leer propios" on public.registros;
drop policy if exists "crear propios" on public.registros;
drop policy if exists "cambiar propios" on public.registros;
drop policy if exists "borrar propios" on public.registros;
create policy "leer propios"    on public.registros for select using (tienda = auth.uid());
create policy "crear propios"   on public.registros for insert with check (tienda = auth.uid());
-- El historial de cambios (coleccion 'bitacora') solo se agrega: no se puede modificar ni borrar
create policy "cambiar propios" on public.registros for update using (tienda = auth.uid() and coleccion <> 'bitacora') with check (tienda = auth.uid() and coleccion <> 'bitacora');
create policy "borrar propios"  on public.registros for delete using (tienda = auth.uid() and coleccion <> 'bitacora');

-- La hora de cada cambio la pone el servidor (así no importa si un equipo tiene mal la hora)
create or replace function public.registros_tocar() returns trigger
language plpgsql as $$ begin new.actualizado := clock_timestamp(); return new; end $$;
drop trigger if exists registros_tocar on public.registros;
create trigger registros_tocar before insert or update on public.registros
for each row execute function public.registros_tocar();
