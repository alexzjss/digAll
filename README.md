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
   - SQL Editor → cole e rode, em ordem, todos os arquivos de `supabase/migrations/` (`0001_init.sql` … `0005_music.sql`).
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
5. **Músicas e Spotify (opcional)**. Sem isto o digest simplesmente não tem músicas.
   - developer.spotify.com/dashboard → *Create app*; em *Redirect URIs* cadastre `https://<seu-site>/api/spotify/callback`
     (o Spotify só aceita https, ou `http://127.0.0.1:<porta>` em desenvolvimento).
   - Vercel: `SPOTIFY_CLIENT_ID` e `SPOTIFY_CLIENT_SECRET` (habilitam o botão "Conectar o Spotify" no perfil).
   - GitHub → Secrets: os mesmos dois (o job diário usa a busca do Spotify). `LASTFM_API_KEY` é opcional (last.fm/api, grátis)
     e habilita "artistas parecidos", o que mais melhora a descoberta.
   - Atenção: apps do Spotify em *Development Mode* exigem que o dono do app tenha **Premium** e aceitam no máximo
     **5 usuários** autorizados (Settings → User Management do app). Quem não estiver na lista continua recebendo músicas,
     só não consegue conectar a conta. Passar disso exige pedir *extended quota* ao Spotify.
6. Entre no app, preencha **/perfil** e rode o workflow de novo (ou espere o dia seguinte).

> O Supabase free pausa projetos depois de 7 dias sem uso. O job diário mantém o seu ativo.

## Músicas

Cada pessoa recebe de 0 a 3 músicas por dia (ajuste em **Perfil → Música**), depois dos itens das categorias. Não é uma
categoria: não tem aba nem feed infinito, e curtir uma música ensina só o gosto musical (não mexe nas notícias, papers etc.).

- **Escolha** (`pipeline/digall/music.py`): gosto = artistas e gêneros mais ouvidos (se conectou o Spotify) + músicas que você
  curtiu/rejeitou. Busca candidatas por gênero e, com Last.fm, por artistas parecidos; ranqueia por similaridade de embedding,
  com ~25% de descoberta e no máximo uma faixa por artista no dia. Sem conexão e sem notas, usa gêneros padrão (`sources.yaml`).
- **Conexão** (Perfil → Conectar o Spotify): OAuth no servidor do app. O token fica numa tabela que o navegador não lê; escopos
  mínimos `user-top-read` e `playlist-modify-private`. Cada 👍 numa música entra na playlist privada **digAll** da sua conta (e sai ao desfazer).
- **Tocar**: embed do Spotify, carregado só ao tocar na capa. Logado no Spotify **Premium** neste navegador, toca a música inteira;
  sem Premium (ou sem login), um trecho de 30 s. Não exige Premium de quem usa o digAll.
- A API do Spotify perdeu as recomendações e outros endpoints em 2024–2026; o digAll usa só os que sobraram
  (busca com no máx. 10 resultados, `/me/top`, playlists).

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
