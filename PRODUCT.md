# digAll — Produto

## Visão

digAll é um feed pessoal de notícias, papers, vídeos e livros. A tela inicial prioriza um fluxo infinito **Para você**; o digest diário é o ponto de entrada em formato de stories, com progresso e um fim claro. A pessoa pode avaliar cada item com um gesto e continuar explorando se quiser.

## Para quem

Leitores curiosos, de língua portuguesa, que alternam entre celular e desktop e querem acompanhar fontes e formatos diferentes sem abrir vários aplicativos. A experiência é mobile-first e todo texto da interface é em português brasileiro.

## Ciclo principal

1. O pipeline coleta conteúdo e atualiza embeddings, tópicos, histórias e os dados de personalização.
2. O digest aparece como histórias diárias; ao terminar o viewer, a conclusão é registrada e a sequência é atualizada.
3. **Para você** continua em um feed infinito, com abas por categoria, ações de gostei/passo, leitura, abertura e compartilhamento.
4. As reações e os eventos alimentam os interesses e o ranking nas próximas execuções.

O digest tem uma conclusão real; a exploração do feed não termina. Uma sequência conta quando a pessoa vê pelo menos cinco itens ou termina as histórias. Proteções são concedidas e usadas pela lógica SQL, com limite de duas. Marcos: 3, 7, 14, 30, 50, 100 e 365 dias.

## Conteúdo e confiança

- Categorias: notícias, papers, vídeos e livros; faixas de música podem aparecer no digest e não têm aba própria.
- Imagens são metadados ou capas verificadas das fontes. Sem imagem válida, o app usa uma composição tipográfica — nunca uma foto inventada.
- “N pessoas leram”, “N fontes”, descoberta e tendências usam metadados reais do ranking. Prova de leitura só aparece com ao menos três pessoas distintas em 24 horas.
- O leitor controla separadamente som e vibração. Ambos começam ligados, podem ser desligados no Perfil e são sincronizados com a conta.
- Notificações respeitam o horário habitual de abertura; a segunda mensagem do dia só é enviada para proteger uma sequência em risco.

## Ranking

O Rank v2 tem três etapas: recuperação de candidatos no Postgres; pontuação de engajamento com LightGBM; e reordenação no cliente compartilhado com Thompson sampling e diversidade MMR. Retenção, stories e apresentação visual não alteram constantes, ordem de features ou comportamento de ranking.

## Plataformas e dados

- PWA em Next.js 15, React 19 e Supabase/Postgres com pgvector e RLS.
- `packages/core` guarda tipos e regras sem dependência de navegador para reutilização futura no Expo.
- O schema Supabase fica exclusivamente no repositório privado `digAll-infra`; este repositório contém o app e o pipeline público.
- O conteúdo real vem das fontes configuradas em `pipeline/sources.yaml`. Não há depoimentos nem métricas de uso fabricadas.

## Acessibilidade

Gestos têm controles visíveis e atalhos de teclado quando aplicável. O layout respeita áreas seguras de dispositivos móveis, texto permanece sobre scrims de alto contraste e `prefers-reduced-motion` desativa Ken Burns e confete. Som e vibração continuam sujeitos às preferências explícitas.
