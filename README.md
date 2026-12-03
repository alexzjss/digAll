# digAll

Digest diário e pessoal de **papers, notícias, vídeos e posts**, escolhido a partir de quem você é e refinado pelo seu 👍/👎.
100% gratuito e sem servidor próprio: GitHub Actions + Supabase (free) + Vercel (Hobby).

```
            ┌───────────────── GitHub Actions (todo dia 06:17 BRT) ─────────────────┐
 perfil ──► │ 1. vetoriza perfis (questionário + notas + "não quero ver")           │
 👍/👎 ───► │ 2. gera buscas por palavra-chave (KeyBERT-like, sem LLM)              │
 cliques ─► │ 3. coleta arXiv · RSS · YouTube · Reddit  → pool compartilhado        │
            │ 4. embeddings locais (MiniLM multilíngue, CPU)                        │
            │ 5. ranking por pessoa: Rocchio → regressão logística → bandit 80/20   │
            └──────────────────────────────┬────────────────────────────────────────┘
                                           ▼
                      Supabase Postgres + pgvector (RLS por usuário)
                                           ▼
                     Web app Next.js na Vercel: feed, 👍/👎, perfil
```

## Como o modelo aprende

| Camada | Quando | O que faz |
|---|---|---|
| **Perfil (prior)** | dia 1 | Questionário e notas viram um vetor de "essência"; o "não quero ver" vira um vetor negativo. |
| **Rocchio** | sempre | Interesse = perfil + média(👍) + 0,3·média(cliques) − média(👎) − evitar. |
| **Regressão logística** | ≥ 12 avaliações | Classificador nos embeddings dos itens avaliados. O peso cresce até 100% com 100 avaliações. |
| **Diversidade (MMR)** | sempre | Evita itens quase iguais e limita a 60% o tipo dominante. |
| **Bandit de exploração** | sempre | Cerca de 20% do digest é descoberta (✨). A fração sobe ou desce (10–35%) conforme a taxa de 👍 da descoberta vs. a dos itens "seguros". |

Sinais usados: 👍/👎 (explícito), clique e tempo fora da aba depois do clique (implícitos).

## Setup (≈ 20 min)

1. **Supabase** (supabase.com, plano free) → novo projeto.
   - SQL Editor → cole e rode `supabase/migrations/0001_init.sql`.
   - Authentication → Sign In / Providers → **desative "Allow new users to sign up"**. Para cada amigo, use Users → *Invite user*.
   - Authentication → URL Configuration → *Site URL* = a URL da Vercel.
   - Connect → copie a *connection string* (Session pooler, porta 5432) para usar como `DATABASE_URL`.
2. **GitHub** → Settings → Secrets and variables → Actions → crie `DATABASE_URL`.
   Actions → *digest-diario* → **Run workflow** para a primeira execução.
3. **Vercel** → importe o repo com *Root Directory* = `web` e defina
   `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY` (Supabase → Project Settings → API).
4. Entre no app, preencha **/perfil** e rode o workflow de novo (ou espere o dia seguinte).

> O Supabase free pausa projetos depois de 7 dias sem uso. O job diário mantém o seu ativo.

## Personalizar fontes

Edite `pipeline/sources.yaml`: categorias do arXiv, feeds RSS, canais do YouTube (`channel_id`) e subreddits.
As buscas por palavra-chave no arXiv são geradas sozinhas a partir dos temas-semente e do que você curte.

## Desenvolvimento

```bash
cd pipeline && pip install -r requirements.txt && pytest -q
DATABASE_URL=postgresql://... python -m digall.run_daily --skip-fetch   # só ranqueia
cd web && cp .env.example .env.local && npm install && npm run dev
```

## Próximos passos

- [ ] Botões "mais disso / menos disso" e "já sabia".
- [ ] Bluesky/Mastodon e transcrições do YouTube para embeddings melhores.
- [ ] Reranker cross-encoder fine-tunado quando houver mais de 1.000 avaliações.
- [ ] Busca semântica no histórico e coleção de "salvos".
- [ ] PWA com notificação diária.
