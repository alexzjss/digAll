-- Pessoas que já existiam antes da 0005 (para testar a migração: ficam privadas e sem consentimento).
insert into auth.users values
 ('00000000-0000-0000-0000-00000000000a','ana.souza@x.com','{"full_name":"Ana Souza","picture":"http://a"}'),
 ('00000000-0000-0000-0000-00000000000b','bruno@x.com','{"full_name":"Ana Souza"}'),
 ('00000000-0000-0000-0000-00000000000c','cris@x.com','{}');
