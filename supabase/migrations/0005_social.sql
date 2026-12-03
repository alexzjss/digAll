-- digAll v3: camada social no estilo Pinterest.
--   * perfil público com @usuário (gerado do nome do Google, nunca do e-mail) e foto
--   * seguir (assimétrico), bloquear, perfil privado
--   * pins (dig fixado no perfil com uma nota) e envios diretos (caixa "Recebidos")
--   * o que os outros veem de um perfil público: fixados, curtidos, abertos (clique) e temas;
--     nunca o "não quero ver", os descartes nem o que só passou pela tela
--   * afinidade entre pessoas = cosseno entre os vetores de interesse que o pipeline já grava
--   * sinal social no feed: digs curtidos por quem você segue sobem um pouco no ranking
--
-- Privacidade: quem já usava o app continua PRIVADO até responder ao aviso (social_consent_at);
-- contas novas nascem públicas (o aviso aparece no /bem-vindo).
-- Leituras sobre outras pessoas passam por funções `security definer` que aplicam
-- público/privado e bloqueios; as tabelas de ratings/events/profiles continuam "só o dono".

-- ---------- perfil público ----------
alter table public.profiles
  add column if not exists handle            text,
  add column if not exists avatar_url        text,
  add column if not exists is_public         boolean not null default false,
  add column if not exists social_consent_at timestamptz,
  add column if not exists social_seen_at    timestamptz not null default now();

alter table public.profiles drop constraint if exists profiles_handle_format;
alter table public.profiles add constraint profiles_handle_format check (
  handle ~ '^[a-z0-9][a-z0-9._]{2,23}$'
  and handle !~ '[._]{2}'
  and handle not in ('admin', 'digall', 'suporte', 'support', 'root', 'me', 'eu', 'null', 'undefined')
);
create unique index if not exists profiles_handle_key on public.profiles (handle);

-- "Ana Souza" → ana.souza (ana.souza2 se já existir). Sem nome (login por e-mail) → leitor, leitor2…
create or replace function public.make_handle(p_name text) returns text
language plpgsql volatile set search_path = public as $$
declare
  base text := lower(coalesce(p_name, ''));
  h text;
  n int := 1;
begin
  base := translate(base, 'áàâãäåéèêëíìîïóòôõöúùûüçñýÿ', 'aaaaaaeeeeiiiiooooouuuucnyy');
  base := regexp_replace(base, '\s+', '.', 'g');
  base := regexp_replace(base, '[^a-z0-9._]', '', 'g');
  base := regexp_replace(base, '[._]{2,}', '.', 'g');
  base := trim(both '._' from left(trim(both '._' from base), 20));
  if length(base) < 3 or base in ('admin', 'digall', 'suporte', 'support', 'root', 'null', 'undefined') then
    base := 'leitor';
  end if;
  h := base;
  while exists (select 1 from profiles where handle = h) loop
    n := n + 1;
    h := base || n::text;
  end loop;
  return h;
end $$;

-- Backfill de quem já usa: nome e foto do Google, @ gerado e PRIVADO (até responder ao aviso).
-- O display_name antigo era a parte do e-mail antes do @: troca pelo nome do Google para não expor o e-mail.
do $$
declare r record;
begin
  for r in
    select p.id, u.email,
           nullif(trim(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', '')), '') as nm,
           coalesce(u.raw_user_meta_data->>'avatar_url', u.raw_user_meta_data->>'picture') as pic,
           p.display_name
      from public.profiles p join auth.users u on u.id = p.id
     where p.handle is null
     order by p.created_at
  loop
    update public.profiles set
      handle = public.make_handle(r.nm),
      avatar_url = coalesce(avatar_url, r.pic),
      display_name = case
        when r.display_name is null or r.display_name = split_part(coalesce(r.email, ''), '@', 1) then coalesce(r.nm, 'Leitor')
        else r.display_name end
     where id = r.id;
  end loop;
end $$;
alter table public.profiles alter column handle set not null;

-- Contas novas: @ automático, nome e foto do Google, públicas (o /bem-vindo avisa e o Perfil permite fechar).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  nm text := nullif(trim(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', '')), '');
begin
  insert into public.profiles (id, display_name, handle, avatar_url, is_public, social_consent_at)
  values (new.id, coalesce(nm, 'Leitor'), public.make_handle(nm),
          coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture'), true, now());
  return new;
end $$;

-- updated_at só muda com o que entra nos embeddings: mexer em @, foto, privacidade ou "visto" não
-- faz o pipeline re-vetorizar o perfil.
create or replace function public.touch_profile_content() returns trigger language plpgsql as $$
begin
  if row(new.about, new.avoid, new.notes, new.topics, new.about_tags, new.avoid_tags, new.notes_tags, new.categories)
     is distinct from
     row(old.about, old.avoid, old.notes, old.topics, old.about_tags, old.avoid_tags, old.notes_tags, old.categories) then
    new.updated_at = now();
  end if;
  return new;
end $$;
drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_profile_content();

-- ---------- seguir, bloquear ----------
create table if not exists public.follows (
  follower   uuid not null default auth.uid() references public.profiles on delete cascade,
  followee   uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower, followee),
  check (follower <> followee)
);
create index if not exists follows_followee_idx on public.follows (followee, created_at desc);

create table if not exists public.blocks (
  blocker    uuid not null default auth.uid() references public.profiles on delete cascade,
  blocked    uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);
create index if not exists blocks_blocked_idx on public.blocks (blocked);

-- Só o servidor (rota /api/notify, com a service role) lê e escreve: um aviso de "novo seguidor" por par, para sempre.
create table if not exists public.follow_notices (
  follower    uuid not null references public.profiles on delete cascade,
  followee    uuid not null references public.profiles on delete cascade,
  notified_at timestamptz not null default now(),
  primary key (follower, followee)
);

-- ---------- pins (fixados) e envios ----------
create table if not exists public.pins (
  id         bigserial primary key,
  user_id    uuid not null default auth.uid() references public.profiles on delete cascade,
  item_id    bigint not null references public.items on delete cascade,
  note       text not null default '' check (char_length(note) <= 280),
  created_at timestamptz not null default now(),
  unique (user_id, item_id)
);
create index if not exists pins_user_idx on public.pins (user_id, created_at desc);

create table if not exists public.shares (
  id          bigserial primary key,
  sender      uuid not null default auth.uid() references public.profiles on delete cascade,
  recipient   uuid not null references public.profiles on delete cascade,
  item_id     bigint not null references public.items on delete cascade,
  note        text not null default '' check (char_length(note) <= 280),
  created_at  timestamptz not null default now(),
  seen_at     timestamptz,
  notified_at timestamptz,
  unique (sender, recipient, item_id),
  check (sender <> recipient)
);
create index if not exists shares_recipient_idx on public.shares (recipient, created_at desc);

-- ---------- regras de visibilidade (usadas pelas políticas e pelas funções) ----------
create or replace function public.blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a));
$$;

-- A mesma pergunta, só sobre mim: é a única forma exposta (não dá para sondar bloqueios entre terceiros).
create or replace function public.blocked_with(p_other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.blocked_between(auth.uid(), p_other);
$$;

-- Posso ver o conteúdo (fixados, curtidos, abertos, temas) desta pessoa?
create or replace function public.can_see(p_owner uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_owner = auth.uid()
      or (exists (select 1 from profiles p where p.id = p_owner and p.is_public)
          and not public.blocked_between(auth.uid(), p_owner));
$$;

-- Seguir: só perfis públicos, sem bloqueio entre os dois.
create or replace function public.can_follow(p_target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and p_target <> auth.uid() and public.can_see(p_target);
$$;

-- Enviar: só para quem eu sigo, sem bloqueio (a pessoa pode ter fechado o perfil depois; o envio direto continua).
create or replace function public.can_send(p_target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and exists (select 1 from follows f where f.follower = auth.uid() and f.followee = p_target)
     and not public.blocked_between(auth.uid(), p_target);
$$;

-- Anti-spam simples: 60 envios por dia por pessoa.
create or replace function public.shares_rate_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from shares where sender = new.sender and created_at > now() - interval '1 day') >= 60 then
    raise exception 'limite de envios por dia atingido' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists shares_rate_limit on public.shares;
create trigger shares_rate_limit before insert on public.shares
  for each row execute function public.shares_rate_limit();

-- Bloquear desfaz o seguir nos dois sentidos e apaga envios ainda não vistos de quem foi bloqueado.
create or replace function public.on_block() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from follows where (follower = new.blocker and followee = new.blocked)
                         or (follower = new.blocked and followee = new.blocker);
  delete from shares where sender = new.blocked and recipient = new.blocker and seen_at is null;
  return new;
end $$;
drop trigger if exists on_block on public.blocks;
create trigger on_block after insert on public.blocks
  for each row execute function public.on_block();

-- ---------- RLS ----------
alter table public.follows        enable row level security;
alter table public.blocks         enable row level security;
alter table public.follow_notices enable row level security; -- sem políticas: só a service role
alter table public.pins           enable row level security;
alter table public.shares         enable row level security;

drop policy if exists "follows read"   on public.follows;
drop policy if exists "follows insert" on public.follows;
drop policy if exists "follows delete" on public.follows;
create policy "follows read"   on public.follows for select to authenticated using (auth.uid() in (follower, followee));
create policy "follows insert" on public.follows for insert to authenticated with check (follower = auth.uid() and public.can_follow(followee));
-- quem segue deixa de seguir; quem é seguido pode remover o seguidor
create policy "follows delete" on public.follows for delete to authenticated using (auth.uid() in (follower, followee));

drop policy if exists "own blocks" on public.blocks;
create policy "own blocks" on public.blocks for all to authenticated using (blocker = auth.uid()) with check (blocker = auth.uid());

drop policy if exists "pins read"  on public.pins;
drop policy if exists "pins write" on public.pins;
create policy "pins read"  on public.pins for select to authenticated using (public.can_see(user_id));
create policy "pins write" on public.pins for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "shares read"   on public.shares;
drop policy if exists "shares insert" on public.shares;
drop policy if exists "shares delete" on public.shares;
-- sem política de update: "visto" é marcado por mark_social_seen(); notified_at, pela rota do servidor
create policy "shares read"   on public.shares for select to authenticated
  using (auth.uid() in (sender, recipient)
         and not public.blocked_with(case when sender = auth.uid() then recipient else sender end));
create policy "shares insert" on public.shares for insert to authenticated
  with check (sender = auth.uid() and public.can_send(recipient) and notified_at is null and seen_at is null);
create policy "shares delete" on public.shares for delete to authenticated using (auth.uid() in (sender, recipient));

grant select, insert, delete on public.follows to authenticated;
grant select, insert, delete on public.blocks to authenticated;
grant select, insert, update, delete on public.pins to authenticated;
grant select, insert, delete on public.shares to authenticated;
grant usage on sequence public.pins_id_seq, public.shares_id_seq to authenticated;

-- ---------- afinidade ----------
-- Cosseno entre os vetores de interesse gerais (o pipeline grava um vetor unitário por pessoa), ou entre os
-- vetores do perfil para quem ainda não tem histórico. Reescala para 0–100: no MiniLM, ~0,1 é "nada a ver"
-- e ~0,85 é "gosto quase igual".
create or replace function public.affinity(a uuid, b uuid) returns int
language sql stable security definer set search_path = public, extensions as $$
  with v as (
    select (select coalesce((select embedding from user_vectors where user_id = a and kind = 'all'),
                            (select embedding from profiles where id = a))) as va,
           (select coalesce((select embedding from user_vectors where user_id = b and kind = 'all'),
                            (select embedding from profiles where id = b))) as vb
  )
  select case when va is null or vb is null then null
              else round(100 * least(1, greatest(0, ((1 - (va <=> vb)) - 0.1) / 0.75)))::int end
    from v;
$$;
revoke execute on function public.affinity(uuid, uuid) from public, anon, authenticated;

-- Temas que a pessoa mostra no perfil público (nunca o "não quero ver").
create or replace function public.public_tags(p_user uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array(
    select distinct t from profiles p, unnest(p.topics || p.about_tags || p.notes_tags) t where p.id = p_user
  ), '{}');
$$;
revoke execute on function public.public_tags(uuid) from public, anon, authenticated;

-- ---------- leituras sociais (RPC) ----------
-- Perfil de alguém pelo @. Sem linha = não existe ou te bloqueou.
create or replace function public.social_profile(p_handle text)
returns table (
  id uuid, handle text, display_name text, avatar_url text, is_public boolean, visible boolean, is_me boolean,
  tags text[], followers int, following int, i_follow boolean, follows_me boolean, blocked_by_me boolean,
  affinity int, n_pins int, n_liked int, n_read int
)
language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  p profiles%rowtype;
  vis boolean;
begin
  if me is null then raise exception 'not authenticated'; end if;
  select * into p from profiles pr where pr.handle = lower(trim(both '@ ' from p_handle));
  if p.id is null or exists (select 1 from blocks b where b.blocker = p.id and b.blocked = me) then
    return;
  end if;
  vis := p.id = me or (p.is_public and not exists (select 1 from blocks b where b.blocker = me and b.blocked = p.id));
  return query select
    p.id, p.handle, p.display_name, p.avatar_url, p.is_public, vis, p.id = me,
    case when vis then public.public_tags(p.id) else '{}'::text[] end,
    (select count(*)::int from follows f where f.followee = p.id),
    (select count(*)::int from follows f where f.follower = p.id),
    exists (select 1 from follows f where f.follower = me and f.followee = p.id),
    exists (select 1 from follows f where f.follower = p.id and f.followee = me),
    exists (select 1 from blocks b where b.blocker = me and b.blocked = p.id),
    case when vis and p.id <> me then public.affinity(me, p.id) end,
    case when vis then (select count(*)::int from pins x where x.user_id = p.id) else 0 end,
    case when vis then (select count(*)::int from ratings r where r.user_id = p.id and r.rating = 1) else 0 end,
    case when vis then (select count(distinct e.item_id)::int from events e where e.user_id = p.id and e.kind = 'click'
                          and not exists (select 1 from ratings r where r.user_id = p.id and r.item_id = e.item_id and r.rating = -1))
         else 0 end;
end $$;

-- Digs de uma pessoa: 'pins' (fixados), 'liked' (curtidos) ou 'read' (abertos no original, menos os que ela descartou).
create or replace function public.person_digs(p_user uuid, p_list text, p_limit int default 60, p_before timestamptz default null)
returns table (
  item_id bigint, url text, source text, kind text, title text, summary text, author text,
  published_at timestamptz, image_url text, at timestamptz, note text
)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if not public.can_see(p_user) then return; end if;
  p_limit := least(greatest(coalesce(p_limit, 60), 1), 120);
  p_before := coalesce(p_before, 'infinity'::timestamptz);
  if p_list = 'pins' then
    return query
      select i.id, i.url, i.source, i.kind, i.title, i.summary, i.author, i.published_at, i.image_url, x.created_at, x.note
        from pins x join items i on i.id = x.item_id
       where x.user_id = p_user and x.created_at < p_before
       order by x.created_at desc limit p_limit;
  elsif p_list = 'liked' then
    return query
      select i.id, i.url, i.source, i.kind, i.title, i.summary, i.author, i.published_at, i.image_url, r.created_at, null::text
        from ratings r join items i on i.id = r.item_id
       where r.user_id = p_user and r.rating = 1 and r.created_at < p_before
       order by r.created_at desc limit p_limit;
  elsif p_list = 'read' then
    return query
      select i.id, i.url, i.source, i.kind, i.title, i.summary, i.author, i.published_at, i.image_url, e.at, null::text
        from (select ev.item_id, max(ev.created_at) as at from events ev
               where ev.user_id = p_user and ev.kind = 'click' group by ev.item_id) e
        join items i on i.id = e.item_id
       where e.at < p_before
         and not exists (select 1 from ratings r where r.user_id = p_user and r.item_id = e.item_id and r.rating = -1)
       order by e.at desc limit p_limit;
  end if;
end $$;

-- Linha de pessoa usada nas listas (busca, sugestões, seguindo, seguidores).
create or replace function public.search_people(p_q text)
returns table (id uuid, handle text, display_name text, avatar_url text, i_follow boolean, affinity int)
language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  q text := lower(trim(both '@ ' from coalesce(p_q, '')));
begin
  if me is null then raise exception 'not authenticated'; end if;
  if length(q) < 2 then return; end if;
  q := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');
  return query
    select p.id, p.handle, p.display_name, p.avatar_url,
           exists (select 1 from follows f where f.follower = me and f.followee = p.id),
           public.affinity(me, p.id)
      from profiles p
     where p.is_public and p.id <> me and not public.blocked_between(me, p.id)
       and (p.handle like q || '%' or lower(p.display_name) like '%' || q || '%')
     order by (p.handle like q || '%') desc, p.handle
     limit 20;
end $$;

-- "Gosto parecido": perfis públicos que você ainda não segue, do mais afim para o menos.
create or replace function public.suggest_people(p_limit int default 12)
returns table (id uuid, handle text, display_name text, avatar_url text, i_follow boolean, affinity int)
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not authenticated'; end if;
  return query
    select s.* from (
      select p.id, p.handle, p.display_name, p.avatar_url, false as i_follow, public.affinity(me, p.id) as affinity
        from profiles p
       where p.is_public and p.id <> me and not public.blocked_between(me, p.id)
         and not exists (select 1 from follows f where f.follower = me and f.followee = p.id)
    ) s
    where s.affinity is not null
    order by s.affinity desc
    limit least(greatest(coalesce(p_limit, 12), 1), 50);
end $$;

-- Quem você segue ('following') ou quem te segue ('followers').
create or replace function public.my_network(p_which text)
returns table (id uuid, handle text, display_name text, avatar_url text, i_follow boolean, affinity int, since timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not authenticated'; end if;
  return query
    select p.id, p.handle, p.display_name, p.avatar_url,
           exists (select 1 from follows f2 where f2.follower = me and f2.followee = p.id),
           case when p.is_public then public.affinity(me, p.id) end,
           f.created_at
      from follows f
      join profiles p on p.id = case when p_which = 'followers' then f.follower else f.followee end
     where (case when p_which = 'followers' then f.followee else f.follower end) = me
       and not public.blocked_between(me, p.id)
     order by f.created_at desc;
end $$;

-- Quem você bloqueou (para desbloquear no Perfil).
create or replace function public.my_blocks()
returns table (id uuid, handle text, display_name text, avatar_url text)
language sql stable security definer set search_path = public as $$
  select p.id, p.handle, p.display_name, p.avatar_url
    from blocks b join profiles p on p.id = b.blocked
   where b.blocker = auth.uid()
   order by b.created_at desc;
$$;

-- Ids de quem eu sigo e posso ver (público e sem bloqueio): base do selo social, dos pins no feed e do ranking.
create or replace function public.visible_followees() returns setof uuid
language sql stable security definer set search_path = public as $$
  select f.followee from follows f join profiles p on p.id = f.followee
   where f.follower = auth.uid() and p.is_public and not public.blocked_between(auth.uid(), f.followee);
$$;

-- Selo social: até 3 pessoas que você segue e curtiram cada dig, mais o total.
create or replace function public.social_badges(p_items bigint[])
returns table (item_id bigint, n int, people jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  return query
    with likers as (
      select r.item_id, p.handle, p.display_name, p.avatar_url,
             row_number() over (partition by r.item_id order by r.created_at desc) as rk
        from ratings r join profiles p on p.id = r.user_id
       where r.item_id = any (coalesce(p_items, '{}')) and r.rating = 1
         and r.user_id in (select public.visible_followees())
    )
    select l.item_id, count(*)::int,
           jsonb_agg(jsonb_build_object('handle', l.handle, 'name', l.display_name, 'avatar', l.avatar_url) order by l.rk)
             filter (where l.rk <= 3)
      from likers l group by l.item_id;
end $$;

-- Pins de quem você segue para misturar no feed de uma categoria: ainda não vistos nem avaliados por você.
create or replace function public.feed_pins(p_kind text, p_exclude bigint[] default '{}', p_limit int default 2)
returns table (
  item_id bigint, url text, source text, kind text, title text, summary text, author text,
  published_at timestamptz, image_url text, pin_note text, pin_handle text, pin_name text, pin_avatar text, pinned_at timestamptz
)
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not authenticated'; end if;
  return query
    select * from (
      select distinct on (i.id)
             i.id, i.url, i.source, i.kind, i.title, i.summary, i.author, i.published_at, i.image_url,
             x.note, p.handle, p.display_name, p.avatar_url, x.created_at
        from pins x
        join items i on i.id = x.item_id
        join profiles p on p.id = x.user_id
       where x.user_id in (select public.visible_followees())
         and i.kind = p_kind
         and x.created_at > now() - interval '30 days'
         and not (i.id = any (coalesce(p_exclude, '{}')))
         and not exists (select 1 from ratings r where r.user_id = me and r.item_id = i.id)
         and not exists (select 1 from feed f where f.user_id = me and f.item_id = i.id)
         and not exists (select 1 from events e where e.user_id = me and e.item_id = i.id and e.kind = 'view')
       order by i.id, x.created_at desc
    ) s
    order by s.created_at desc
    limit least(greatest(coalesce(p_limit, 2), 1), 10);
end $$;

-- Caixa "Recebidos".
create or replace function public.inbox(p_limit int default 100)
returns table (
  share_id bigint, created_at timestamptz, seen_at timestamptz, note text,
  sender_handle text, sender_name text, sender_avatar text,
  item_id bigint, url text, source text, kind text, title text, summary text, author text,
  published_at timestamptz, image_url text
)
language sql stable security definer set search_path = public as $$
  select s.id, s.created_at, s.seen_at, s.note, p.handle, p.display_name, p.avatar_url,
         i.id, i.url, i.source, i.kind, i.title, i.summary, i.author, i.published_at, i.image_url
    from shares s
    join profiles p on p.id = s.sender
    join items i on i.id = s.item_id
   where s.recipient = auth.uid() and not public.blocked_between(s.sender, s.recipient)
   order by s.created_at desc
   limit least(greatest(coalesce(p_limit, 100), 1), 300);
$$;

-- Ponto de novidade na navegação: envios não vistos e seguidores novos desde a última visita à aba Pessoas.
create or replace function public.social_unread()
returns table (shares int, followers int)
language sql stable security definer set search_path = public as $$
  select
    (select count(*)::int from shares s where s.recipient = auth.uid() and s.seen_at is null
        and not public.blocked_between(s.sender, s.recipient)),
    (select count(*)::int from follows f, profiles me
      where me.id = auth.uid() and f.followee = me.id and f.created_at > me.social_seen_at);
$$;

create or replace function public.mark_social_seen() returns void
language sql volatile security definer set search_path = public as $$
  update shares set seen_at = now() where recipient = auth.uid() and seen_at is null;
  update profiles set social_seen_at = now() where id = auth.uid();
$$;

-- Ninguém anônimo chama nada disso.
do $$
declare f text;
begin
  foreach f in array array[
    'blocked_with(uuid)', 'can_see(uuid)', 'can_follow(uuid)', 'can_send(uuid)',
    'social_profile(text)', 'person_digs(uuid, text, int, timestamptz)', 'search_people(text)',
    'suggest_people(int)', 'my_network(text)', 'my_blocks()', 'visible_followees()',
    'social_badges(bigint[])', 'feed_pins(text, bigint[], int)', 'inbox(int)', 'social_unread()', 'mark_social_seen()'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.make_handle(text) from public, anon, authenticated;
revoke execute on function public.blocked_between(uuid, uuid) from public, anon, authenticated;

-- ---------- sinal social no feed infinito ----------
-- Igual à versão de 0003_reels.sql, com um empurrão leve para digs curtidos por quem você segue:
-- a distância cai 0,03 por pessoa (até 3). A ordem continua dominada pelo seu próprio gosto.
create or replace function public.followee_likes() returns table (item_id bigint, n int)
language sql stable security definer set search_path = public as $$
  select r.item_id, least(count(*), 3)::int from ratings r
   where r.rating = 1 and r.created_at > now() - interval '60 days'
     and r.user_id in (select public.visible_followees())
   group by r.item_id;
$$;
revoke execute on function public.followee_likes() from public, anon;
grant execute on function public.followee_likes() to authenticated;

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
  with social as (select * from public.followee_likes()),
  cand as (
    select i.*,
           case when i.kind = 'book' or i.fetched_at > now() - interval '7 days' then 0 else 1 end as tier,
           case when q is null then random() else (i.embedding <=> q) end
             - 0.03 * coalesce(s.n, 0) as dist
      from items i
      left join social s on s.item_id = i.id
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
    select r.*, true as is_explore from ranked r
     where r.rk > n_exploit and r.rk <= n_exploit + greatest(p_limit * 10, 40)
     order by random() limit n_explore
  ),
  picked as (
    select e.*, e.rk::float8 as pos from exploit e
    union all
    select d.*, (row_number() over () * (n_exploit::float8 / greatest(n_explore, 1))) + 0.5 as pos
      from discover d
  )
  select p.id, p.url, p.source, p.kind, p.title, p.summary, p.author, p.published_at, p.image_url,
         p.is_explore, null::smallint
    from picked p
   order by p.pos;
end $$;

grant execute on function public.next_items(text, int, bigint[], bigint[], bigint[]) to authenticated;
