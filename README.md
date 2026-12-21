# digAll

Feed pessoal, em tela cheia, de **Notícias · Papers · Vídeos · Livros**. O digest diário abre em stories; depois dele, o feed infinito **Para você** continua aprendendo com as reações.

## Produto

- **Stories do dia:** progresso por item, resumo final e conclusão registrada somente quando o viewer chega ao fim.
- **Para você:** feed infinito ranqueado, com abas por categoria, reações de gostei/passo e abertura do original.
- **Expo mobile:** Início, Explorar, Curtidos, Pessoas e Perfil; cartões paginados, stories, leitura, gestos e reprodução de vídeo/música.
- **Sequências:** streak, proteções automáticas e marcos calculados no SQL.
- **Descobertas:** cartões surpresa vindos da política Thompson; temas e histórias reais na página Explorar.
- **Prova social:** curtidas, leitores e fontes usam somente contagens reais do ranking.
- **Preferências:** sons e vibração independentes, além de notificações no horário habitual.
- **PWA:** instalável no celular; versão web responsiva com rail fora do cartão em desktop.

## Como funciona

```
GitHub Actions (job diário)
  └─ coleta fontes, enriquece imagens, cria embeddings, tópicos e histórias
  └─ atualiza interesses, bandits e treina/ativa LTR quando há dados suficientes
            │
            ▼
Supabase (Postgres + pgvector, com RLS)
  └─ rank_candidates(): etapa 1, recuperação de candidatos
            │
            ▼
Web app Next.js na Vercel (PWA) ou cliente Expo
  └─ etapa 2: LightGBM estima engajamento; etapa 3: Thompson + MMR reordenam
  └─ grava impressões e motivos; as reações alimentam o próximo treino
```

Um workflow horário separado envia notificações perto do horário habitual da pessoa e, às 20h locais, pode lembrar uma sequência de pelo menos três dias ainda incompleta. O envio é deduplicado e limitado a duas notificações por dia.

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

O workflow de notificações usa `pip install -r requirements-notify.txt` e não instala PyTorch nem sentence-transformers. As variáveis do app estão em `apps/web/.env.example`; o job diário e o horário habitual usam `DATABASE_URL` e as chaves VAPID dos secrets do GitHub Actions.

### Aplicativo Expo

O workspace `apps/mobile` usa Expo Router, TypeScript e as dependências nativas compatíveis com o SDK. Configure `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON` e `EXPO_PUBLIC_API_URL` conforme `apps/mobile/.env.example`:

```bash
cp apps/mobile/.env.example apps/mobile/.env
npm run start -w apps/mobile

# export web estático do app
npm run export:web -w apps/mobile
```

Para testar a exportação web contra o Next local, defina `ALLOWED_ORIGINS` no ambiente do Next como a origem em que o diretório `apps/mobile/dist` será servido. A allowlist CORS vale somente para `/api/feed` e `/api/today`; vazia, não libera origens web. Em um emulador ou dispositivo físico, use em `EXPO_PUBLIC_API_URL` um endereço do host que seja alcançável por esse dispositivo.

`npm run typecheck` inclui web, core e mobile. A migração privada `0010_expo_push_tokens.sql` armazena tokens Expo; o workflow horário envia por Expo Push e Web Push sem instalar as dependências pesadas de treinamento, mantendo o limite e a deduplicação compartilhados.

## Personalizar as fontes

Edite `pipeline/sources.yaml`: categorias do arXiv, feeds RSS, canais do YouTube (`channel_id`), subreddits e a lista de livros do Projeto Gutenberg (`id` de gutenberg.org/ebooks/<id>). As buscas do arXiv são geradas a partir dos temas e das suas reações.

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `apps/web/` | App Next.js (páginas, componentes, PWA) |
| `apps/mobile/` | App Expo Router para Android, iOS e web exportada |
| `packages/core/` | Tipos, helpers puros e acesso a dados compartilhados |
| `pipeline/` | Coleta, embeddings, interesses, bandits e treino do ranking (Python) |
| `pipeline/sources.yaml` | Fontes de conteúdo |
| `.github/workflows/` | CI, job diário e notificações horárias |
| `PRODUCT.md`, `DESIGN.md` | Produto e linguagem visual |

## Próximos passos

- [ ] Prints reais com dados simulados (ver seção Telas).
- [ ] Gestos extras: "já sabia" e "mais disso / menos disso".
- [ ] Transcrições do YouTube para melhorar os embeddings.
- [ ] Busca semântica nos curtidos.
- [ ] Reranker mais forte quando houver mais de 1.000 avaliações.
