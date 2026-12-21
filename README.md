# digAll

Um feed pessoal de conteúdo, no formato Reels/TikTok, com quatro categorias: **Notícias · Papers · Vídeos · Livros**.

Todo dia chega um **digest** com 1 item de cada categoria e de 0 a 3 músicas. Depois, cada aba vira um feed infinito que aprende com as suas reações: arraste para a direita se gostou, para a esquerda se não curtiu.

> Status: **MVP** em uso pessoal. Roda 100% em serviços gratuitos (GitHub Actions, Supabase e Vercel Hobby).

## O que o MVP faz

- **Digest diário**: 1 item por categoria, gerado todo dia de manhã (06:17, horário de Brasília).
- **Feed por categoria**: abas com cards em tela cheia, que carregam mais itens ao rolar.
- **Reação com um gesto**: gostei (→ ou ♥), não curti (← ou ✕), desfazer em 4 s.
- **Curtidos**: tudo que você curtiu, em um só lugar.
- **Perfil**: escolha das categorias, notificação diária e questionário inicial de interesses.
- **Aprendizado**: o feed se ajusta ao que você curte e rejeita, com uma parte de descoberta de temas novos.
- **PWA**: instalável no celular, com notificação push.

## Fora do MVP (por enquanto)

- Vida social (perfis públicos, seguir pessoas, enviar digs). O código existe, mas fica fora do escopo inicial.
- Música com reprodução completa (depende de conta Spotify Premium).
- Busca nos curtidos e coleções.

## Telas

Capturas de tela em celular (390 × 844), com **dados simulados**: usuária fictícia, itens e fontes inventados, sem nenhuma conta real.

| Início (digest do dia) | Notícias (feed) | Curtidos | Perfil |
|---|---|---|---|
| ![Início](docs/screenshots/01-inicio.png) | ![Notícias](docs/screenshots/02-noticias.png) | ![Curtidos](docs/screenshots/03-curtidos.png) | ![Perfil](docs/screenshots/04-perfil.png) |

## Como funciona

```
GitHub Actions (todo dia)
  └─ coleta arXiv, RSS, YouTube, Reddit, Gutenberg
  └─ gera embeddings e calcula o interesse de cada pessoa
  └─ monta o digest e envia a notificação
            │
            ▼
Supabase (Postgres + pgvector, com RLS)
  └─ next_items(): ranqueia o feed no próprio banco
            │
            ▼
Web app Next.js na Vercel (PWA)
```

Cada reação (♥, ✕, clique, tempo de tela) atualiza o vetor de interesse. O ranking combina:

- o questionário inicial e as notas do perfil;
- a média do que você curtiu e rejeitou, por categoria;
- uma classificação simples quando há avaliações suficientes;
- cerca de 20% de descoberta, para não virar bolha.

## Como rodar localmente

Requisitos: Node.js 22, Python 3.12 e Docker. O schema e as chaves não ficam neste repositório; o schema fica no repositório privado `digAll-infra`.

```bash
# banco local (na raiz do digAll)
cp -a /caminho/para/digAll-infra/supabase ./supabase
npx supabase start

# web (na raiz do digAll)
npm ci
cp apps/web/.env.example apps/web/.env.local
# preencha NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY
npm run dev

# pipeline (ranking e coleta)
cd pipeline
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
pytest -q
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  python -m digall.run_daily --skip-fetch
```

As variáveis que o app e o job diário leem estão em `apps/web/.env.example` e em `.github/workflows/daily.yml`.

## Personalizar as fontes

Edite `pipeline/sources.yaml`: categorias do arXiv, feeds RSS, canais do YouTube (`channel_id`), subreddits e a lista de livros do Projeto Gutenberg (`id` de gutenberg.org/ebooks/<id>). As buscas do arXiv são geradas a partir dos temas e das suas reações.

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `apps/web/` | App Next.js (páginas, componentes, PWA) |
| `packages/core/` | Tipos, helpers puros e acesso a dados compartilhados |
| `pipeline/` | Coleta, embeddings, ranking e envio do digest (Python) |
| `pipeline/sources.yaml` | Fontes de conteúdo |
| `.github/workflows/` | CI e job diário |
| `PRODUCT.md`, `DESIGN.md` | Produto e linguagem visual |

## Próximos passos

- [ ] Prints reais com dados simulados (ver seção Telas).
- [ ] Gestos extras: "já sabia" e "mais disso / menos disso".
- [ ] Transcrições do YouTube para melhorar os embeddings.
- [ ] Busca semântica nos curtidos.
- [ ] Reranker mais forte quando houver mais de 1.000 avaliações.
