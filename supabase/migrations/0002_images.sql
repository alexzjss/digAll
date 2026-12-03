-- Imagens dos itens: miniatura (og:image / media:thumbnail / YouTube) guardada e indexada.
alter table public.items add column if not exists image_url text;

-- Índices para o feed e para o enriquecimento (itens recentes ainda sem imagem).
create index if not exists items_kind_idx on public.items (kind);
create index if not exists items_image_missing_idx on public.items (id) where image_url is null;

-- A view precisa ser recriada para expor a nova coluna.
drop view if exists public.feed_view;
create view public.feed_view with (security_invoker = true) as
  select f.user_id, f.day, f.position, f.score, f.explore,
         i.id as item_id, i.url, i.source, i.kind, i.title, i.summary, i.author, i.published_at,
         i.image_url, r.rating
  from public.feed f
  join public.items i on i.id = f.item_id
  left join public.ratings r on r.user_id = f.user_id and r.item_id = f.item_id;
