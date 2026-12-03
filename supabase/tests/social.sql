-- Regras de quem vê o quê na camada social (0005_social.sql), testadas com RLS de verdade.
-- Rode com supabase/tests/run.sh (Postgres local com pgvector, como superusuário).
\set ON_ERROR_STOP 1
\set QUIET 1
-- helpers (como postgres)
create function public.t_assert(ok boolean, msg text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FALHOU: %', msg; end if; raise notice 'ok: %', msg; end $$;
grant execute on function public.t_assert(boolean, text) to authenticated, anon;
create function public.t_fails(sql text, msg text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then raise notice 'ok (recusado: %): %', sqlerrm, msg; return; end;
  raise exception 'FALHOU (deveria recusar): %', msg;
end $$;
grant execute on function public.t_fails(text, text) to authenticated, anon;

-- mundo: 4 itens com embeddings; vetores de interesse parecidos para A e B
insert into items (id, url, source, kind, title, embedding, fetched_at) values
 (1,'u1','rss:x','news','Item 1', array_fill(0.1::real, array[384])::vector, now()),
 (2,'u2','rss:x','news','Item 2', (array_fill(0.1::real, array[383]) || array[0.9::real])::vector, now()),
 (3,'u3','arxiv','paper','Item 3', array_fill(0.2::real, array[384])::vector, now()),
 (4,'u4','rss:x','news','Item 4', (array[0.9::real] || array_fill(0.05::real, array[383]))::vector, now());
insert into user_vectors (user_id, kind, embedding) values
 ('00000000-0000-0000-0000-00000000000a','all', array_fill(0.1::real, array[384])::vector),
 ('00000000-0000-0000-0000-00000000000b','all', (array_fill(0.1::real, array[383]) || array[0.3::real])::vector);
update profiles set topics = '{machine learning,física}', about_tags='{música}', avoid_tags='{futebol}' where handle='ana.souza2';
-- A e B respondem ao aviso: públicos. C fica privado.
update profiles set is_public = true, social_consent_at = now() where handle in ('ana.souza','ana.souza2');

-- conta nova: pública desde o início, @ automático, sem e-mail
insert into auth.users values ('00000000-0000-0000-0000-00000000000d','dora.x@x.com','{"name":"Dóra  Ünïcode!!"}');
select t_assert((select handle = 'dora.unicode' and is_public and social_consent_at is not null and display_name = 'Dóra  Ünïcode!!' from profiles where id='00000000-0000-0000-0000-00000000000d'), 'conta nova nasce pública com @ gerado do nome');

-- updated_at não muda ao mexer só no social (não re-vetoriza)
update profiles set updated_at = '2020-01-01' where handle='ana.souza';
update profiles set is_public = true, social_seen_at = now() where handle='ana.souza';
select t_assert((select updated_at = '2020-01-01' from profiles where handle='ana.souza'), 'mudar privacidade não dispara re-vetorização');
update profiles set topics = '{x}' where handle='ana.souza';
select t_assert((select updated_at > '2020-01-01' from profiles where handle='ana.souza'), 'mudar temas dispara re-vetorização');
update profiles set topics = '{machine learning,arte}' where handle='ana.souza';

-- ========== como B (ana.souza2): atividade ==========
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b', false);
insert into ratings (user_id,item_id,rating) values (auth.uid(),1,1),(auth.uid(),3,-1);
insert into events (user_id,item_id,kind) values (auth.uid(),2,'click'),(auth.uid(),3,'click'),(auth.uid(),4,'view');
insert into pins (item_id, note) values (2, 'leiam isso!');
select t_fails($$insert into pins (user_id, item_id) values ('00000000-0000-0000-0000-00000000000a', 4)$$, 'não dá para fixar em nome de outra pessoa');
select t_fails($$insert into pins (item_id, note) values (4, repeat('x', 281))$$, 'nota limitada a 280');
select t_fails($$update profiles set handle = 'ab' where id = auth.uid()$$, '@ curto demais');
select t_fails($$update profiles set handle = 'ana.souza' where id = auth.uid()$$, '@ repetido');
select t_fails($$update profiles set handle = 'Admin' where id = auth.uid()$$, '@ com maiúscula');

-- ========== como A (ana.souza) ==========
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a', false);
select t_assert((select count(*) = 0 from profiles where handle = 'ana.souza2'), 'tabela profiles continua só do dono');
select t_assert((select count(*) = 0 from ratings where user_id = '00000000-0000-0000-0000-00000000000b'), 'ratings alheios continuam invisíveis');
select t_assert((select count(*) = 0 from events where user_id = '00000000-0000-0000-0000-00000000000b'), 'events alheios continuam invisíveis');
select t_fails($$select public.blocked_between('00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000c')$$, 'sondar bloqueio entre terceiros');
select t_fails($$select public.affinity('00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000c')$$, 'afinidade entre terceiros');

insert into follows (follower, followee) values (auth.uid(), '00000000-0000-0000-0000-00000000000b');
select t_fails($$insert into follows (follower, followee) values (auth.uid(), '00000000-0000-0000-0000-00000000000c')$$, 'seguir perfil privado');
select t_fails($$insert into follows (follower, followee) values ('00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-00000000000b')$$, 'seguir em nome de outra pessoa');
select t_fails($$insert into follows (follower, followee) values (auth.uid(), auth.uid())$$, 'seguir a si mesmo');

select t_assert((select visible and not is_me and i_follow and not follows_me and followers = 1 and affinity between 1 and 100
                   and n_liked = 1 and n_read = 1 and n_pins = 1
                   and tags @> '{machine learning,física,música}' and not ('futebol' = any(tags))
                 from social_profile('@Ana.Souza2')), 'perfil de B: visível, afinidade, contagens, temas sem o "não quero ver"');
select t_assert((select array_agg(item_id) = '{1}' from person_digs('00000000-0000-0000-0000-00000000000b','liked')), 'curtidos de B');
select t_assert((select array_agg(item_id) = '{2}' from person_digs('00000000-0000-0000-0000-00000000000b','read')), 'abertos de B, sem o que ela descartou, sem o que só viu');
select t_assert((select note = 'leiam isso!' from person_digs('00000000-0000-0000-0000-00000000000b','pins')), 'fixados de B com nota');
select t_assert((select n = 1 and people->0->>'handle' = 'ana.souza2' from social_badges('{1,2}') where item_id = 1), 'selo social: B curtiu o item 1');
select t_assert((select count(*) = 1 from feed_pins('news')), 'pin de B aparece no feed de notícias de A');
select t_assert((select count(*) = 0 from feed_pins('paper')), 'pin não aparece em outra categoria');
select t_assert((select count(*) = 1 from followee_likes() where item_id = 1), 'sinal social do ranking');
select t_assert((select count(*) >= 1 from next_items('news', 8)), 'next_items continua funcionando com o sinal social');
select t_assert((select count(*) = 0 from search_people('leitor')), 'perfil privado (C) não aparece na busca');
select t_assert((select count(*) = 2 from search_people('ana')) = false and (select count(*) = 1 from search_people('ana')), 'busca acha B e não a si mesmo');
select t_assert((select count(*) = 1 from search_people('dóra')), 'busca por nome');
select t_assert((select count(*) = 0 from search_people('%')), 'curinga % não lista todo mundo');
select t_assert((select not visible and tags = '{}' and affinity is null and n_liked = 0 from social_profile('leitor')), 'perfil privado: só o nome');
select t_assert((select count(*) = 0 from person_digs('00000000-0000-0000-0000-00000000000c','liked')), 'curtidos de perfil privado: nada');

insert into events (user_id,item_id,kind) values (auth.uid(),2,'view');
select t_assert((select count(*) = 0 from feed_pins('news')), 'pin já visto não volta');

-- envios
insert into shares (recipient, item_id, note) values ('00000000-0000-0000-0000-00000000000b', 1, 'olha');
select t_fails($$insert into shares (recipient, item_id) values ('00000000-0000-0000-0000-00000000000c', 1)$$, 'enviar para quem não sigo');
select t_fails($$insert into shares (recipient, item_id, notified_at) values ('00000000-0000-0000-0000-00000000000b', 4, now())$$, 'cliente não marca notified_at');
select t_fails($$insert into shares (sender, recipient, item_id) values ('00000000-0000-0000-0000-00000000000d','00000000-0000-0000-0000-00000000000b', 4)$$, 'enviar em nome de outra pessoa');
update shares set notified_at = now();
select t_assert((select notified_at is null from shares limit 1), 'cliente não consegue atualizar shares');

-- ========== como B ==========
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b', false);
select t_assert((select shares = 1 and followers = 1 from social_unread()), 'B tem 1 envio e 1 seguidor novos');
select t_assert((select note = 'olha' and sender_handle = 'ana.souza' and item_id = 1 from inbox()), 'caixa Recebidos de B');
select t_assert((select count(*) = 1 from my_network('followers')), 'seguidores de B');
select mark_social_seen();
select t_assert((select shares = 0 and followers = 0 from social_unread()), 'marcar como visto zera o ponto');
select t_assert((select follows_me and not i_follow from social_profile('ana.souza')), 'B vê que A a segue');

-- B bloqueia A
insert into blocks (blocked) values ('00000000-0000-0000-0000-00000000000a');
select t_assert((select count(*) = 1 from my_blocks()), 'lista de bloqueados');
select t_assert((select blocked_by_me and not visible from social_profile('ana.souza')), 'B vê A como bloqueada');

-- ========== como A, bloqueada ==========
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a', false);
select t_assert((select count(*) = 0 from social_profile('ana.souza2')), 'quem bloqueou some');
select t_assert((select count(*) = 0 from person_digs('00000000-0000-0000-0000-00000000000b','liked')), 'bloqueada não vê curtidos');
select t_assert((select count(*) = 0 from follows), 'bloqueio desfez o seguir');
select t_assert((select count(*) = 0 from search_people('ana')), 'bloqueada não acha na busca');
select t_assert((select count(*) = 0 from shares), 'bloqueada não vê o envio antigo');
select t_assert((select count(*) = 0 from pins), 'bloqueada não lê pins pela tabela');
select t_fails($$insert into follows (follower, followee) values (auth.uid(), '00000000-0000-0000-0000-00000000000b')$$, 'seguir quem te bloqueou');

-- ========== anônimo ==========
reset role; set role anon;
select set_config('request.jwt.claim.sub','', false);
select t_fails($$select * from social_profile('ana.souza')$$, 'anônimo não chama funções sociais');
select t_assert((select count(*) = 0 from pins) and (select count(*) = 0 from shares) and (select count(*) = 0 from follows), 'anônimo não lê pins, envios nem seguidores');
reset role;
\echo TODOS OS TESTES PASSARAM
