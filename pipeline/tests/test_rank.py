import numpy as np

from digall import rank
from digall.keywords import keyphrases
from digall.models import UserState

D = 384


def unit(v):
    return v / np.linalg.norm(v)


def make_world(seed=0, per_topic=60):
    """3 'tópicos' sintéticos: cada item é o centro do tópico + ruído."""
    rng = np.random.default_rng(seed)
    centers = [unit(rng.normal(size=D)) for _ in range(3)]
    X, topic = [], []
    for t, c in enumerate(centers):
        for _ in range(per_topic):
            X.append(unit(c + 0.6 * unit(rng.normal(size=D))))
            topic.append(t)
    return np.asarray(X, np.float32), np.asarray(topic), centers


KINDS3 = ["news", "paper", "video"]


def kinds_for(n):
    return [KINDS3[i % 3] for i in range(n)]


def test_cold_start_profile_ranks_matching_topic_first():
    X, topic, centers = make_world()
    u = UserState(id="u", profile_vec=centers[0], avoid_vec=None)
    s = rank.score(u, X, kinds_for(len(X)), np.random.default_rng(1))
    top = np.argsort(-s)[:20]
    assert (topic[top] == 0).mean() > 0.9


def test_feedback_shifts_interest_and_avoid_pushes_down():
    X, topic, centers = make_world()
    liked = np.where(topic == 1)[0][:20]
    disliked = np.where(topic == 0)[0][:20]
    u = UserState(
        id="u", profile_vec=centers[0], avoid_vec=centers[2],
        liked=[X[i] for i in liked], liked_kinds=["news"] * len(liked),
        disliked=[X[i] for i in disliked], disliked_kinds=["news"] * len(disliked),
    )
    kinds = ["news"] * len(X)
    s = rank.score(u, X, kinds, np.random.default_rng(1))
    by_topic = [s[topic == t].mean() for t in range(3)]
    assert by_topic[1] > max(by_topic[0], by_topic[2])
    # o 'não quero ver' empurra o tópico 2 para baixo
    u.avoid_vec = None
    s_no_avoid = rank.score(u, X, kinds, np.random.default_rng(1))
    assert s[topic == 2].mean() < s_no_avoid[topic == 2].mean()


def test_category_vector_specializes_per_category():
    """Gosta do tópico 1 em vídeos e do tópico 2 em notícias: cada categoria puxa para o seu lado."""
    X, topic, centers = make_world()
    t1, t2 = np.where(topic == 1)[0][:10], np.where(topic == 2)[0][:10]
    u = UserState(
        id="u", profile_vec=centers[0], avoid_vec=None,
        liked=[X[i] for i in [*t1, *t2]], liked_kinds=["video"] * 10 + ["news"] * 10,
    )
    general = rank.interest_vector(u)
    video, news = rank.category_vector(u, "video", general), rank.category_vector(u, "news", general)
    assert video @ centers[1] > news @ centers[1]
    assert news @ centers[2] > video @ centers[2]
    # categoria sem avaliações próprias = vetor geral
    assert np.allclose(rank.category_vector(u, "book", general), general)


def test_weak_signals_nudge_interest():
    X, topic, centers = make_world()
    base = UserState(id="u", profile_vec=centers[0], avoid_vec=None)
    nudged = UserState(
        id="u", profile_vec=centers[0], avoid_vec=None,
        lingered=[X[i] for i in np.where(topic == 1)[0][:20]],
        skipped=[X[i] for i in np.where(topic == 2)[0][:20]],
    )
    a, b = rank.interest_vector(base), rank.interest_vector(nudged)
    assert b @ centers[1] > a @ centers[1]
    assert b @ centers[2] < a @ centers[2]
    assert b @ centers[0] > 0.8  # sinal fraco não apaga o perfil


def test_learned_model_kicks_in_with_enough_ratings():
    X, topic, _ = make_world()
    u = UserState(
        id="u", profile_vec=None, avoid_vec=None,
        liked=[X[i] for i in np.where(topic == 2)[0][:15]],
        disliked=[X[i] for i in np.where(topic == 1)[0][:15]],
    )
    probs, alpha = rank.learned_scores(u, X)
    assert probs is not None and 0 < alpha <= 1
    assert probs[topic == 2].mean() > probs[topic == 1].mean() + 0.3


def test_daily_digest_one_per_enabled_category_in_order():
    X, topic, centers = make_world()
    kinds = [["news", "paper", "video", "book"][i % 4] for i in range(len(X))]
    u = UserState(id="u", profile_vec=centers[0], avoid_vec=None)
    rng = np.random.default_rng(3)
    s = rank.score(u, X, kinds, rng)
    picks = rank.daily_digest(s, kinds, ["book", "news", "video", "paper"], 0.0, rng)
    assert [kinds[i] for i, _, _ in picks] == ["news", "paper", "video", "book"]
    for i, sc, explore in picks:  # sem exploração: sempre o melhor da categoria
        same = [j for j in range(len(X)) if kinds[j] == kinds[i]]
        assert not explore and sc == max(s[j] for j in same)
    # categoria desligada fica de fora
    picks = rank.daily_digest(s, kinds, ["news", "book"], 0.0, rng)
    assert [kinds[i] for i, _, _ in picks] == ["news", "book"]


def test_daily_digest_explores_and_handles_missing_category():
    s = np.array([0.9, 0.8, 0.7, 0.6, 0.5])
    kinds = ["news"] * 5
    picks = rank.daily_digest(s, kinds, ["news", "paper", "video", "book"], 1.0, np.random.default_rng(0))
    assert len(picks) == 1 and picks[0][2] and picks[0][0] != 0  # descoberta: não é o 1º
    single = rank.daily_digest(np.array([0.3]), ["book"], ["book"], 1.0, np.random.default_rng(0))
    assert single == [(0, 0.3, False)]  # um só candidato: não há o que explorar


def test_explore_rate_adapts():
    assert rank.explore_rate({}) == rank.BASE_EXPLORE
    assert rank.explore_rate({"explore": (20, 30), "exploit": (10, 100)}) > rank.BASE_EXPLORE
    assert rank.explore_rate({"explore": (0, 40), "exploit": (60, 100)}) < rank.BASE_EXPLORE


def test_keyphrases_without_llm():
    vocab = {}

    def fake_embed(texts):  # bag-of-words determinístico só para o teste
        out = []
        for t in texts:
            v = np.zeros(64)
            for w in t.lower().split():
                v[vocab.setdefault(w, len(vocab) % 64)] += 1
            out.append(v / (np.linalg.norm(v) + 1e-9))
        return np.asarray(out)

    texts = [
        "Reinforcement learning from human feedback for recommender systems",
        "Contextual bandits for news recommendation with human feedback",
    ]
    kws = keyphrases(texts, fake_embed, top_n=3)
    assert len(kws) == 3 and all(isinstance(k, str) and k for k in kws)


def test_entry_image_extraction_and_https_only():
    from digall.enrich import og_image  # noqa: F401  (importa sem erro)
    from digall.sources.feeds import entry_image, https_image

    assert https_image("http://x.com/a.jpg") == "https://x.com/a.jpg"
    assert https_image("//x.com/a.jpg") == "https://x.com/a.jpg"
    assert https_image("data:image/png;base64,AAAA") is None
    assert https_image("https://x.com/pixel.gif") is None
    yt = {"media_thumbnail": [{"url": "https://i.ytimg.com/vi/abc/hqdefault.jpg"}]}
    assert entry_image(yt) == "https://i.ytimg.com/vi/abc/hqdefault.jpg"
    html_entry = {"summary": '<p>oi</p><img src="http://x.com/capa.png" width=600>'}
    assert entry_image(html_entry) == "https://x.com/capa.png"
    assert entry_image({"summary": "sem imagem"}) is None


def test_gutenberg_passages_skip_license_titles_and_fragments():
    from digall.sources.books import passages

    good = (
        "It is not death that a man should fear, but he should fear never beginning to live. "
        "Very little is needed to make a happy life; it is all within yourself, in your way of thinking."
    ) * 2
    text = (
        "The Project Gutenberg eBook of Something\n\n"
        "*** START OF THE PROJECT GUTENBERG EBOOK SOMETHING ***\n\n"
        "CHAPTER I. THE BEGINNING OF ALL THINGS AND THEIR NATURE IN THE WORLD AS SEEN\n\n"
        + good.replace(". ", ".\n", 1) + "\n\n"
        + "short one.\n\n"
        + ("a sentence that never really ends and keeps going " * 6) + "\n\n"
        + "1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15 " * 10 + "\n\n"
        "*** END OF THE PROJECT GUTENBERG EBOOK SOMETHING ***\n\nlicense text " * 30
    )
    ps = passages(text)
    assert ps == [good]


def test_reddit_post_linking_arxiv_becomes_paper():
    from digall.models import Item
    from digall.sources.feeds import reddit_item

    it = reddit_item(
        Item(url="https://www.reddit.com/r/MachineLearning/comments/x", source="reddit:r/ML", kind="news", title="t"),
        '<a href="https://arxiv.org/abs/2401.01234v2">[link]</a>',
    )
    assert it.kind == "paper" and it.url == "https://arxiv.org/abs/2401.01234"
    plain = reddit_item(Item(url="https://www.reddit.com/r/science/x", source="reddit:r/science", kind="news", title="t"))
    assert plain.kind == "news"


def test_push_message_and_skip_without_key(monkeypatch):
    from digall import push

    m = push.message(["Um título", "Outro", "Terceiro"])
    assert m["title"] == "Seu digest chegou: 3 itens" and "Um título" in m["body"] and m["url"] == "/"
    monkeypatch.delenv("VAPID_PRIVATE_KEY", raising=False)
    assert push.send_all([(1, "u", "https://push", "k", "a")], {"u": m}) == []


# ---------- camada social ----------
def test_social_boost_is_a_capped_tiebreak():
    from digall import rank

    scores = np.asarray([0.80, 0.80, 0.70, 0.50], dtype=np.float32)
    ids = [10, 11, 12, 13]
    out = rank.social_boost(scores, ids, {11: 1, 12: 9})
    assert out[1] > out[0]  # empate desfeito por quem você segue
    assert out[2] == np.float32(0.70) + np.float32(rank.SOCIAL_BOOST * rank.SOCIAL_CAP)  # teto de 3 pessoas
    assert out[0] > out[2]  # não passa por cima de um item claramente melhor para você
    assert out[3] == scores[3]
    assert rank.social_boost(scores, ids, {}) is scores


def test_daily_push_mentions_social_news():
    from digall import push

    m = push.message(["Título A", "Título B"], (2, 1))
    assert m["body"].startswith("+2 digs recebidos, 1 novo seguidor · ")
    assert m["tag"] == "digest-diario"
    assert push.message(["A"], (1, 0))["body"].startswith("+1 dig recebido · ")
    assert push.message(["A"], (0, 3))["body"].startswith("3 novos seguidores · ")
    assert push.message(["A"])["body"] == "A"
    assert push.message(["A"], (0, 0))["body"] == "A"


def test_empty_vapid_subject_falls_back_to_default(monkeypatch):
    # GitHub entrega variável não definida como string vazia: não pode virar claim "sub" vazio
    from digall import push

    seen = {}

    def fake_webpush(**kw):
        seen["claims"] = kw["vapid_claims"]

    import sys, types

    class WebPushException(Exception):
        pass

    fake = types.ModuleType("pywebpush")
    fake.webpush = fake_webpush
    fake.WebPushException = WebPushException
    monkeypatch.setitem(sys.modules, "pywebpush", fake)  # não precisa da lib real para testar o fallback
    monkeypatch.setenv("VAPID_PRIVATE_KEY", "x")
    monkeypatch.setenv("VAPID_SUBJECT", "")
    push.send_all([(1, "u", "https://e/1", "p", "a")], {"u": {"title": "t"}})
    assert seen["claims"]["sub"] == "mailto:digall@example.com"
