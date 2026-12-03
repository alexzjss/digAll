# digAll

Feed pessoal no formato Reels/TikTok, dividido em **Notícias · Papers · Vídeos · Livros**.
Todo dia chega um **digest com 1 item de cada categoria**; depois, cada aba vira um feed infinito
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

## Setup (≈ 20 min)

1. **Supabase** (supabase.com, plano free) → novo projeto.
   - SQL Editor → cole e rode, em ordem, `supabase/migrations/0001_init.sql`, `0002_images.sql` e `0003_reels.sql`.
   - Authentication → Sign In / Providers → deixe **"Allow new users to sign up"** ligado (o cadastro é aberto) e ative o provedor **Google**.
   - Authentication → URL Configuration → *Site URL* = a URL da Vercel.
   - Connect → copie a *connection string* (Session pooler, porta 5432) para usar como `DATABASE_URL`.
2. **GitHub** → Settings → Secrets and variables → Actions → crie `DATABASE_URL`.
   Actions → *digest-diario* → **Run workflow** para a primeira execução.
3. **Vercel** → importe o repo com *Root Directory* = `web` e defina
   `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON` (Supabase → Project Settings → API).
4. **Notificação diária (opcional)** → gere um par de chaves VAPID com `npx web-push generate-vapid-keys`.
   - Vercel: `NEXT_PUBLIC_VAPID_PUBLIC_KEY` = chave pública.
   - GitHub → Secrets: `VAPID_PRIVATE_KEY` = chave privada; Variables: `VAPID_SUBJECT` = `mailto:voce@exemplo.com`.
   - No iPhone, o push só funciona com o app adicionado à tela inicial (iOS 16.4+).
5. Entre no app, preencha **/perfil** e rode o workflow de novo (ou espere o dia seguinte).

> O Supabase free pausa projetos depois de 7 dias sem uso. O job diário mantém o seu ativo.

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

**Bancada do digest** (`pipeline/bench/`): roda o pipeline real dia após dia, em datas simuladas,
com personas de interesses diferentes, e confere invariantes e precisão. Usa um Postgres com
pgvector e um banco descartável (o nome precisa conter `bench`, porque o script apaga o schema):

```bash
cd pipeline && BENCH_DATABASE_URL=postgresql://postgres@localhost:5433/digall_bench \
  python -m bench.simulate --days 40 --out bench-report.md
BENCH_DATABASE_URL=... pytest tests/test_bench.py    # sem a variável, esses testes são pulados
```

O embedding na bancada é determinístico (por tópico), não o modelo multilíngue, então ela mede a
lógica de ranqueamento e o banco, não a qualidade semântica do modelo real.

## Próximos passos

- [ ] "Já sabia" e "mais disso / menos disso" como gestos extras.
- [ ] Bluesky/Mastodon e transcrições do YouTube para embeddings melhores.
- [ ] Reranker cross-encoder fine-tunado quando houver mais de 1.000 avaliações.
- [ ] Busca semântica nos Curtidos.
