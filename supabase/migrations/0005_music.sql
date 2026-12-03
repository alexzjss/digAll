-- Música no digest: 1 a 3 faixas por dia por pessoa, sem virar categoria (sem aba nem feed infinito).
-- As faixas são itens `kind = 'music'`: avaliação, desfazer, curtidos e eventos reaproveitam as tabelas existentes.

alter table public.items drop constraint if exists items_kind_check;
alter table public.items add constraint items_kind_check check (kind in ('news', 'paper', 'video', 'book', 'music'));

-- quantas músicas entram no digest (0 desliga)
alter table public.profiles
  add column if not exists music_per_day smallint not null default 2;
alter table public.profiles drop constraint if exists profiles_music_per_day_check;
alter table public.profiles add constraint profiles_music_per_day_check check (music_per_day between 0 and 3);

-- ---------- conexão com o Spotify ----------
-- O refresh token NÃO é legível pelo navegador: a tabela não tem política de leitura. O acesso é
-- só por funções (security definer) que agem sobre a própria pessoa (auth.uid()); o pipeline usa
-- a role postgres e lê direto.
create table if not exists public.spotify_connections (
  user_id         uuid primary key references public.profiles on delete cascade,
  spotify_user_id text not null,
  display_name    text,
  refresh_token   text not null,
  scope           text,
  playlist_id     text,                 -- playlist privada "digAll" onde os 👍 de músicas são guardados
  revoked_at      timestamptz,          -- preenchido quando o Spotify recusa o token (pessoa removeu o acesso)
  created_at      timestamptz default now(),
  updated_at      timestamptz default now()
);
alter table public.spotify_connections enable row level security;
revoke all on public.spotify_connections from anon, authenticated;

create or replace function public.save_spotify_connection(
  p_spotify_user_id text, p_display_name text, p_refresh_token text, p_scope text
) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  insert into spotify_connections (user_id, spotify_user_id, display_name, refresh_token, scope)
  values (auth.uid(), p_spotify_user_id, p_display_name, p_refresh_token, p_scope)
  on conflict (user_id) do update
    set spotify_user_id = excluded.spotify_user_id,
        display_name    = excluded.display_name,
        refresh_token   = excluded.refresh_token,
        scope           = excluded.scope,
        -- outra conta do Spotify: a playlist antiga não existe nela
        playlist_id     = case when spotify_connections.spotify_user_id = excluded.spotify_user_id
                               then spotify_connections.playlist_id end,
        revoked_at      = null,
        updated_at      = now();
end $$;

create or replace function public.delete_spotify_connection() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  delete from spotify_connections where user_id = auth.uid();
end $$;

-- o que a tela de perfil e o feed podem saber, sem o token
create or replace function public.spotify_status()
returns table (connected boolean, display_name text)
language sql stable security definer set search_path = public as $$
  select true, c.display_name from spotify_connections c
   where c.user_id = auth.uid() and c.revoked_at is null;
$$;

-- só o servidor do app (com a sessão da pessoa) precisa disto, para falar com o Spotify em nome dela
create or replace function public.spotify_credentials()
returns table (refresh_token text, playlist_id text)
language sql stable security definer set search_path = public as $$
  select c.refresh_token, c.playlist_id from spotify_connections c
   where c.user_id = auth.uid() and c.revoked_at is null;
$$;

create or replace function public.update_spotify_connection(
  p_refresh_token text default null, p_playlist_id text default null, p_revoked boolean default false
) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  update spotify_connections set
    refresh_token = coalesce(p_refresh_token, refresh_token),
    playlist_id   = coalesce(p_playlist_id, playlist_id),
    revoked_at    = case when p_revoked then now() else revoked_at end,
    updated_at    = now()
  where user_id = auth.uid();
end $$;

revoke all on function public.save_spotify_connection(text, text, text, text) from public, anon;
revoke all on function public.delete_spotify_connection() from public, anon;
revoke all on function public.spotify_status() from public, anon;
revoke all on function public.spotify_credentials() from public, anon;
revoke all on function public.update_spotify_connection(text, text, boolean) from public, anon;
grant execute on function public.save_spotify_connection(text, text, text, text) to authenticated;
grant execute on function public.delete_spotify_connection() to authenticated;
grant execute on function public.spotify_status() to authenticated;
grant execute on function public.spotify_credentials() to authenticated;
grant execute on function public.update_spotify_connection(text, text, boolean) to authenticated;
