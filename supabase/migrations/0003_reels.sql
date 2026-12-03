-- digAll v2: feed estilo Reels por categoria (Notícias · Papers · Vídeos · Livros).
--   * nova categoria `book` (citações + trechos do Gutenberg); `post` (Reddit) vira `news`
--   * vetores de interesse por categoria (o pipeline grava todo dia)
--   * next_items(): feed infinito ranqueado no próprio Postgres, que reage às avaliações da sessão
--   * sinais fracos: `view` (tempo do card na tela) e `expand` (abriu a aba de leitura)
--   * categorias ligáveis no perfil, tela de Curtidos e Web Push

-- ---------- categorias ----------
update public.items set kind = 'news' where kind = 'post';
alter table public.items drop constraint if exists items_kind_check;
alter table public.items add constraint items_kind_check check (kind in ('news', 'paper', 'video', 'book'));

alter table public.profiles
  add column if not exists categories text[] not null default '{news,paper,video,book}';

-- ---------- sinais implícitos ----------
alter table public.events drop constraint if exists events_kind_check;
alter table public.events add constraint events_kind_check check (kind in ('click', 'dwell', 'view', 'expand'));
create index if not exists events_user_item_idx on public.events (user_id, item_id);

-- ---------- vetores de interesse por categoria ----------
-- kind = 'all' (geral) ou uma categoria. O pipeline recalcula diariamente.
create table if not exists public.user_vectors (
  user_id    uuid references public.profiles on delete cascade,
  kind       text not null check (kind in ('all', 'news', 'paper', 'video', 'book')),
  embedding  vector(384) not null,
  explore    real not null default 0.2,  -- fração de descoberta decidida pelo bandit
  updated_at timestamptz default now(),
  primary key (user_id, kind)
);
alter table public.user_vectors enable row level security;
create policy "own vectors" on public.user_vectors for select using (auth.uid() = user_id);

create index if not exists items_kind_fetched_idx on public.items (kind, fetched_at desc);

-- ---------- feed infinito ----------
-- Devolve os próximos itens de uma categoria para quem chama (auth.uid()).
--   p_exclude  : ids já carregados na tela
--   p_likes    : ids curtidos nesta sessão  → puxam o vetor de interesse na hora
--   p_dislikes : ids rejeitados nesta sessão → empurram
-- Ordem: primeiro os itens recentes (7 dias); esgotados, amplia até 60 dias.
-- ~20% (ou a fração do bandit) vem de uma faixa intermediária do ranking: descoberta.
create or replace function public.next_items(
  p_kind text,
  p_limit int default 8,
  p_exclude bigint[] default '{}',
  p_likes bigint[] default '{}',
  p_dislikes bigint[] default '{}'
)
returns table (
  item_id bigint, url text, source text, kind text, title text, summary text, author text,
  published_at timestamptz, image_url text, explore boolean, rating smallint
)
language plpgsql stable security invoker set search_path = public, extensions as $$
declare
  uid uuid := auth.uid();
  q vector(384);
  rate real := 0.2;
  liked vector(384);
  disliked vector(384);
  n_explore int;
  n_exploit int;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  p_limit := least(greatest(coalesce(p_limit, 8), 1), 30);

  select v.embedding, v.explore into q, rate from user_vectors v
   where v.user_id = uid and v.kind = p_kind;
  if q is null then
    select v.embedding, v.explore into q, rate from user_vectors v
     where v.user_id = uid and v.kind = 'all';
  end if;
  if q is null then
    select p.embedding into q from profiles p where p.id = uid;
  end if;
  rate := coalesce(rate, 0.2);

  -- Reação em tempo real: interesse = 2·estável + média(👍 da sessão) − média(👎 da sessão).
  if q is not null then
    select avg(i.embedding) into liked from items i
     where i.id = any (coalesce(p_likes, '{}')) and i.embedding is not null;
    select avg(i.embedding) into disliked from items i
     where i.id = any (coalesce(p_dislikes, '{}')) and i.embedding is not null;
    q := q + q;
    if liked is not null then q := q + liked; end if;
    if disliked is not null then q := q - disliked; end if;
  end if;

  n_explore := case when p_limit >= 4 then greatest(1, round(p_limit * rate)::int) else 0 end;
  n_exploit := p_limit - n_explore;

  return query
  with cand as (
    select i.*,
           -- livros não envelhecem; o resto prefere os últimos 7 dias e depois amplia
           case when i.kind = 'book' or i.fetched_at > now() - interval '7 days' then 0 else 1 end as tier,
           case when q is null then random() else (i.embedding <=> q) end as dist
      from items i
     where i.kind = p_kind
       and i.embedding is not null
       and i.fetched_at > now() - interval '60 days'
       and not (i.id = any (coalesce(p_exclude, '{}')))
       and not exists (select 1 from ratings r where r.user_id = uid and r.item_id = i.id)
       and not exists (select 1 from feed f where f.user_id = uid and f.item_id = i.id)
       and not exists (select 1 from events e where e.user_id = uid and e.item_id = i.id and e.kind = 'view')
  ),
  ranked as (
    select c.*, row_number() over (order by c.tier, c.dist) as rk from cand c
  ),
  exploit as (
    select r.*, false as is_explore from ranked r where r.rk <= n_exploit
  ),
  discover as (
    -- descoberta: sorteia na faixa entre o fim do "seguro" e ~10× o pedido
    select r.*, true as is_explore from ranked r
     where r.rk > n_exploit and r.rk <= n_exploit + greatest(p_limit * 10, 40)
     order by random() limit n_explore
  ),
  picked as (
    select e.*, e.rk::float8 as pos from exploit e
    union all
    -- intercala: o j-ésimo item de descoberta entra depois de j·(seguros/descobertas) itens seguros
    select d.*, (row_number() over () * (n_exploit::float8 / greatest(n_explore, 1))) + 0.5 as pos
      from discover d
  )
  select p.id, p.url, p.source, p.kind, p.title, p.summary, p.author, p.published_at, p.image_url,
         p.is_explore, null::smallint
    from picked p
   order by p.pos;
end $$;

grant execute on function public.next_items(text, int, bigint[], bigint[], bigint[]) to authenticated;

-- ---------- digest (view) com o tipo novo ----------
drop view if exists public.feed_view;
create view public.feed_view with (security_invoker = true) as
  select f.user_id, f.day, f.position, f.score, f.explore,
         i.id as item_id, i.url, i.source, i.kind, i.title, i.summary, i.author, i.published_at,
         i.image_url, r.rating
  from public.feed f
  join public.items i on i.id = f.item_id
  left join public.ratings r on r.user_id = f.user_id and r.item_id = f.item_id;

-- ---------- curtidos ----------
create or replace view public.liked_view with (security_invoker = true) as
  select r.user_id, r.created_at as liked_at,
         i.id as item_id, i.url, i.source, i.kind, i.title, i.summary, i.author, i.published_at, i.image_url
  from public.ratings r
  join public.items i on i.id = r.item_id
  where r.rating = 1;

-- ---------- Web Push ----------
create table if not exists public.push_subscriptions (
  id         bigserial primary key,
  user_id    uuid not null references public.profiles on delete cascade,
  endpoint   text unique not null,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz default now()
);
alter table public.push_subscriptions enable row level security;
create policy "own push" on public.push_subscriptions for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
