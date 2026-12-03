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


def test_cold_start_profile_ranks_matching_topic_first():
    X, topic, centers = make_world()
    u = UserState(id="u", items_per_day=15, profile_vec=centers[0], avoid_vec=None)
    s = rank.score(u, X, np.random.default_rng(1))
    top = np.argsort(-s)[:20]
    assert (topic[top] == 0).mean() > 0.9


def test_feedback_shifts_interest_and_avoid_pushes_down():
    X, topic, centers = make_world()
    u = UserState(
        id="u", items_per_day=15, profile_vec=centers[0], avoid_vec=centers[2],
        liked=[X[i] for i in np.where(topic == 1)[0][:20]],
        disliked=[X[i] for i in np.where(topic == 0)[0][:20]],
    )
    s = rank.score(u, X, np.random.default_rng(1))
    by_topic = [s[topic == t].mean() for t in range(3)]
    assert by_topic[1] > by_topic[0] > by_topic[2]


def test_learned_model_kicks_in_with_enough_ratings():
    X, topic, _ = make_world()
    u = UserState(
        id="u", items_per_day=15, profile_vec=None, avoid_vec=None,
        liked=[X[i] for i in np.where(topic == 2)[0][:15]],
        disliked=[X[i] for i in np.where(topic == 1)[0][:15]],
    )
    probs, alpha = rank.learned_scores(u, X)
    assert probs is not None and 0 < alpha <= 1
    assert probs[topic == 2].mean() > probs[topic == 1].mean() + 0.3


def test_select_returns_n_unique_with_exploration_mixed_in():
    X, topic, centers = make_world()
    u = UserState(id="u", items_per_day=15, profile_vec=centers[0], avoid_vec=None)
    rng = np.random.default_rng(3)
    s = rank.score(u, X, rng)
    kinds = ["paper", "news", "video"] * (len(X) // 3)
    picks = rank.select(s, X, kinds, 15, 0.2, rng)
    idx = [p[0] for p in picks]
    assert len(picks) == 15 and len(set(idx)) == 15
    assert sum(p[2] for p in picks) == 3
    assert not picks[0][2]  # o primeiro item é sempre 'seguro'


def test_select_handles_tiny_pool():
    X, _, centers = make_world(per_topic=1)
    s = np.array([0.9, 0.5, 0.1])
    picks = rank.select(s, X, ["paper"] * 3, 15, 0.2, np.random.default_rng(0))
    assert sorted(p[0] for p in picks) == [0, 1, 2]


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
