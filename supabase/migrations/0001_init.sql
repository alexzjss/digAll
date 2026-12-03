-- digAll: schema inicial (Supabase / Postgres + pgvector)
-- Dimensão 384 = paraphrase-multilingual-MiniLM-L12-v2

create extension if not exists vector;

-- Perfil = "essência" de cada pessoa (questionário + notas). O pipeline gera os embeddings.
create table public.profiles (
  id              uuid primary key references auth.users on delete cascade,
  display_name    text,
  about           text default '',   -- quem você é, o que faz, o que quer aprender
  avoid           text default '',   -- o que NÃO quer ver
  notes           text default '',   -- CV / notas / textos seus colados
  topics          text[] default '{}', -- temas-semente para as buscas diárias
  items_per_day   int default 15,
  embedding       vector(384),       -- vetor positivo do perfil
  avoid_embedding vector(384),       -- vetor negativo
  embedded_at     timestamptz,
  updated_at      timestamptz default now(),
  created_at      timestamptz default now()
);

-- Pool de itens compartilhado entre todos os usuários (coletado e vetorizado uma vez).
create table public.items (
  id           bigserial primary key,
  url          text unique not null,
  source       text not null,   -- ex.: arxiv, rss:hn, youtube:<canal>, reddit:r/xyz
  kind         text not null check (kind in ('paper','news','video','post')),
  title        text not null,
  summary      text,
  author       text,
  published_at timestamptz,
  fetched_at   timestamptz default now(),
  embedding    vector(384)
);
create index items_fetched_at_idx on public.items (fetched_at desc);

-- O digest diário de cada pessoa.
create table public.feed (
  user_id  uuid   references public.profiles on delete cascade,
  item_id  bigint references public.items on delete cascade,
  day      date not null,
  position int  not null,
  score    real,
  explore  boolean default false, -- true = item de descoberta (bandit)
  primary key (user_id, item_id)
);
create index feed_user_day_idx on public.feed (user_id, day desc);

-- Feedback explícito: 👍 (1) / 👎 (-1). Um por item; mudar de ideia sobrescreve.
create table public.ratings (
  user_id    uuid   references public.profiles on delete cascade,
  item_id    bigint references public.items on delete cascade,
  rating     smallint not null check (rating in (-1, 1)),
  created_at timestamptz default now(),
  primary key (user_id, item_id)
);

-- Sinais implícitos: clique e tempo fora (lendo/assistindo) depois do clique.
create table public.events (
  id         bigserial primary key,
  user_id    uuid   references public.profiles on delete cascade,
  item_id    bigint references public.items on delete cascade,
  kind       text not null check (kind in ('click','dwell')),
  value      real default 1,  -- dwell: segundos
  created_at timestamptz default now()
);
create index events_user_idx on public.events (user_id, created_at desc);

-- Cria o perfil automaticamente quando alguém faz login pela primeira vez.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name) values (new.id, split_part(new.email, '@', 1));
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- RLS: cada pessoa só vê e mexe nos próprios dados. O pipeline conecta como `postgres` e ignora RLS.
alter table public.profiles enable row level security;
alter table public.items    enable row level security;
alter table public.feed     enable row level security;
alter table public.ratings  enable row level security;
alter table public.events   enable row level security;

create policy "own profile read"   on public.profiles for select using (auth.uid() = id);
create policy "own profile update" on public.profiles for update using (auth.uid() = id);
create policy "items readable"     on public.items    for select to authenticated using (true);
create policy "own feed"           on public.feed     for select using (auth.uid() = user_id);
create policy "own ratings"        on public.ratings  for all    using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own events insert"  on public.events   for insert with check (auth.uid() = user_id);
create policy "own events read"    on public.events   for select using (auth.uid() = user_id);

-- Embeddings são grandes e inúteis no browser: o front lê pela view sem eles.
create view public.feed_view with (security_invoker = true) as
  select f.user_id, f.day, f.position, f.score, f.explore,
         i.id as item_id, i.url, i.source, i.kind, i.title, i.summary, i.author, i.published_at,
         r.rating
  from public.feed f
  join public.items i on i.id = f.item_id
  left join public.ratings r on r.user_id = f.user_id and r.item_id = f.item_id;

-- updated_at automático (o pipeline re-vetoriza perfis com updated_at > embedded_at).
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();
