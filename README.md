# digAll

Feed pessoal no formato Reels/TikTok, dividido em **Notícias · Papers · Vídeos · Livros**.
Todo dia chega um **digest com 1 item de cada categoria** e **1 a 3 músicas** (Spotify, opcional); depois, cada aba vira um feed infinito
que aprende com você. Arraste para a direita (gostei) ou para a esquerda (não curti).
100% gratuito e sem servidor próprio: GitHub Actions + Supabase (free) + Vercel (Hobby).

```
            ┌───────────────── GitHub Actions (todo dia 06:17 BRT) ─────────────────┐
 perfil ──► │ 1. vetoriza perfis (questionário + notas + "não quero ver")           │
 ♥ / ✕ ───► │ 2. gera buscas por palavra-chave (KeyBERT-like, sem LLM)              │
 tempo  ──► │ 3. coleta arXiv · RSS · YouTube · Reddit · Gutenberg · citações       │
 de tela    │ 4. embeddings locais (MiniLM multilíngue, CPU)                        │
            │ 5. vetores de interesse (geral + por categoria) e digest 1-de-cada    │
            │ 6. notificação "seu digest chegou" (Web Push)                         │
            └──────────────────────────────┬────────────────────────────────────────┘
                                           ▼
          Supabase Postgres + pgvector (RLS) — next_items(): feed infinito ranqueado
          no próprio banco, reagindo às avaliações da sessão em tempo real
                                           ▼
          Web app Next.js na Vercel (PWA): abas, cards em tela cheia, swipe, Curtidos
```

## Como usar

| Gesto | Celular | Computador |
|---|---|---|
| Próximo / anterior | arrastar para cima / para baixo | ↓ / ↑ (ou J / K) |
| Gostei | arrastar para a direita ou ♥ | → (ou L) |
| Não curti | arrastar para a esquerda ou ✕ | ← (ou H) |
| Ler mais | tocar no texto ou "Ler" | Enter |
| Abrir original | "Abrir" | O |

Errou o gesto? O aviso "Desfazer" fica 4 s na tela. Tudo que você curte vai para **Curtidos**.
No **Perfil** dá para desligar categorias e ativar a notificação diária.

## Pessoas (camada social)

Inspirada no Pinterest, não no Instagram: o centro são os digs, não as pessoas.

| O quê | Como funciona |
|---|---|
| **Perfil** | `/u/<@usuário>`: foto, @, fixados, curtidos, abertos (clicados no original) e temas. O @ nasce do nome do Google (nunca do e-mail) e pode ser trocado no Perfil. |
| **Seguir** | Assimétrico, sem pedido de amizade. Só perfis públicos. |
| **Enviar** (botão da lateral ou tecla S) | *Fixar* no seu perfil com uma nota; *enviar* direto para quem você segue (chega em Pessoas → Recebidos); ou mandar o *link* `/d/<id>` para fora. |
| **Afinidade** | % calculada pelo cosseno entre os vetores de interesse das duas pessoas, mais os temas em comum. A aba Descobrir sugere quem tem gosto parecido. |
| **No feed** | Selo "Ana e +2 que você segue curtiram"; pins de quem você segue entram no feed da categoria (no máximo 1 por página de 8); e curtidas de quem você segue dão um empurrão leve no ranking (até 3 pessoas, ≈ 0,03 de cosseno). |
| **Privacidade** | Perfil público ou privado (Perfil → Perfil social). Nunca aparecem: "não quero ver", descartes, tempo de tela, o que só passou pelo feed. Bloquear desfaz o seguir nos dois sentidos e esconde tudo. Quem já usava antes desta versão fica privado até responder ao aviso. |
| **Avisos** | Push na hora para "recebeu um dig" e "novo seguidor" (opcional, variáveis em `web/.env.example`) e um resumo "+2 digs recebidos, 1 novo seguidor" no push diário. Ponto de novidade na aba Pessoas. |

Todas as regras de quem vê o quê ficam no banco (migration `0005_social.sql`, aplicada no Supabase fora deste repositório público): as tabelas antigas
continuam "só o dono" e as leituras sobre outras pessoas passam por funções que aplicam público/privado e bloqueios.
Na escala atual (dezenas de pessoas), tudo é calculado na hora, sem pré-processamento.

## Como o modelo aprende

| Camada | Quando | O que faz |
|---|---|---|
| **Perfil (prior)** | dia 1 | Questionário e notas viram um vetor de "essência"; o "não quero ver" vira um vetor negativo. |
| **Rocchio** | sempre | Interesse = perfil + média(♥) + 0,3·média(cliques) ± 0,2·tempo de tela − média(✕) − evitar. |
| **Ajuste por categoria** | sempre | Cada categoria soma ao vetor geral o que você curtiu/rejeitou nela (gosta de vídeos de matemática, mas de notícias de política). |
| **Tempo real** | na sessão | O feed infinito (função `next_items` no Postgres) puxa o vetor para o que você curtiu agora e afasta o que rejeitou. |
| **Regressão logística** | ≥ 12 avaliações | Classificador nos embeddings dos itens avaliados. O peso cresce até 100% com 100 avaliações. |
| **Bandit de exploração** | sempre | Cerca de 20% é descoberta (selo "Descoberta"). A fração sobe ou desce (10–35%) conforme a taxa de ♥ da descoberta vs. a dos itens "seguros". |
| **Janela que se amplia** | feed infinito | Primeiro os itens dos últimos 7 dias; esgotados, até 60 dias (com selo de data). Livros não envelhecem. |

Sinais usados: ♥/✕ (explícitos); clique, leitura na aba que sobe, tempo fora do app depois de abrir o original
e tempo de cada card na tela (passou em menos de 2 s = leve negativo; ficou mais de 10 s = leve positivo).

## Setup

O banco, as chaves e o deploy são configurados em privado e não ficam documentados neste repositório.
As variáveis que o app e o job diário leem estão em `web/.env.example` e em `.github/workflows/daily.yml`.

## Músicas

Cada pessoa recebe de 0 a 3 músicas por dia (ajuste em **Perfil → Música**), depois dos itens das categorias. Não é uma
categoria: não tem aba nem feed infinito, e curtir uma música ensina só o gosto musical (não mexe nas notícias, papers etc.).

- **Escolha** (`pipeline/digall/music.py`): gosto = músicas curtidas/rejeitadas. Candidatas por gênero (busca do Spotify com o
  token do próprio app) e, com Last.fm, por artistas parecidos; ranqueadas por similaridade de embedding, com ~25% de descoberta
  e no máximo uma faixa por artista no dia. Sem notas ainda, usa gêneros padrão (`sources.yaml`). Ninguém conecta conta nenhuma.
- **Tocar**: embed do Spotify, carregado só ao tocar na capa (música inteira com Premium logado; senão, 30 s).

## Personalizar fontes

Edite `pipeline/sources.yaml`: categorias do arXiv, feeds RSS, canais do YouTube (`channel_id`), subreddits
e, em `books`, a lista de clássicos do Gutenberg (`id` de gutenberg.org/ebooks/<id>) e a API de citações.
As buscas por palavra-chave no arXiv são geradas sozinhas a partir dos temas-semente e do que você curte.

## Desenvolvimento

```bash
cd pipeline && pip install -r requirements.txt && pytest -q
DATABASE_URL=postgresql://... python -m digall.run_daily --skip-fetch   # só ranqueia
cd web && cp .env.example .env.local && npm install && npm run dev
```

## Próximos passos

- [ ] "Já sabia" e "mais disso / menos disso" como gestos extras.
- [ ] Bluesky/Mastodon e transcrições do YouTube para embeddings melhores.
- [ ] Reranker cross-encoder fine-tunado quando houver mais de 1.000 avaliações.
- [ ] Busca semântica nos Curtidos.
- [ ] Coleções (pastas) de digs, públicas ou privadas, que dá para seguir.
- [ ] Denúncia de notas e perfis; pré-cálculo da afinidade no job diário quando passar de ~1.000 pessoas.
