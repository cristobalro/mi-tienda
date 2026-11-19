-- =============================================================
-- Mi Tienda · candado para el Historial de cambios (versión 1.2)
-- Pega TODO este texto en Supabase > SQL Editor > New query > Run
-- Hace que los registros del historial (bitácora) no se puedan
-- modificar ni borrar, ni siquiera con la cuenta de la tienda.
-- =============================================================
drop policy if exists "cambiar propios" on public.registros;
drop policy if exists "borrar propios" on public.registros;
create policy "cambiar propios" on public.registros for update
  using (tienda = auth.uid() and coleccion <> 'bitacora')
  with check (tienda = auth.uid() and coleccion <> 'bitacora');
create policy "borrar propios" on public.registros for delete
  using (tienda = auth.uid() and coleccion <> 'bitacora');
