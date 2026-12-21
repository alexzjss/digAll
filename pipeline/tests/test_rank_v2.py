from datetime import datetime, timedelta, timezone

import numpy as np

from digall import arms, ltr
from digall.interests import Signal, build_interests, decay_weight
from digall.stories import Story, StoryItem, cluster_items
from digall.topics import KeywordVectors, assign_topics


def unit(vector):
    vector = np.asarray(vector, dtype=np.float32)
    return vector / np.linalg.norm(vector)


def test_topics_assign_best_keyword_and_majority_area_for_low_similarity():
    catalog = KeywordVectors(
        slugs=["alpha", "beta", "gamma"],
        areas=["Área A", "Área B", "Área B"],
        vectors=np.eye(4, dtype=np.float32)[:3],
    )
    assigned, areas, scores = assign_topics(
        np.asarray([[1, 0, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], dtype=np.float32),
        catalog,
    )
    assert assigned == ["alpha", "gamma", None]
    assert areas == ["Área A", "Área B", "Área B"]
    assert scores == [1.0, 1.0, 0.0]


def test_stories_merge_vectors_and_keep_distinct_sources():
    now = datetime.now(timezone.utc)
    items = [
        StoryItem(1, "Notícia 1", "fonte-a", now - timedelta(hours=2), unit([1, 0, 0])),
        StoryItem(2, "Notícia 2", "fonte-b", now - timedelta(hours=1), unit([0.99, 0.1, 0])),
    ]
    assignments = cluster_items(items, [], now)
    assert assignments[0][1] is assignments[1][1]
    story = assignments[0][1]
    assert story.n_items == 2
    assert story.n_sources == 2
    assert np.isclose(np.linalg.norm(story.centroid), 1)


def test_stories_split_dissimilar_items_and_identical_source_titles():
    now = datetime.now(timezone.utc)
    items = [
        StoryItem(1, "Mesmo título", "fonte-a", now - timedelta(hours=2), unit([1, 0, 0])),
        StoryItem(2, "Outra história", "fonte-b", now - timedelta(hours=1), unit([0, 1, 0])),
        StoryItem(3, "Mesmo título", "fonte-a", now, unit([1, 0, 0])),
    ]
    assignments = cluster_items(items, [], now)
    assert len({id(story) for _, story in assignments}) == 3


def test_stories_do_not_merge_outside_48_hour_window_or_process_items_after_72_hours():
    now = datetime.now(timezone.utc)
    old = Story(
        id=10,
        centroid=unit([1, 0, 0]),
        title="Antiga",
        rep_item_id=1,
        first_seen=now - timedelta(days=3),
        last_seen=now - timedelta(hours=49),
        sources={"fonte-a"},
        member_titles={("fonte-a", "Antiga")},
    )
    items = [
        StoryItem(2, "Recente", "fonte-b", now - timedelta(hours=1), unit([1, 0, 0])),
        StoryItem(3, "Muito antiga", "fonte-c", now - timedelta(hours=73), unit([1, 0, 0])),
    ]
    assignments = cluster_items(items, [old], now)
    assert len(assignments) == 1
    assert assignments[0][1] is not old
    assert assignments[0][1].id is None


def test_interest_decay_and_long_term_spherical_clusters():
    assert np.isclose(decay_weight(1, 30, 30), 0.5)
    now = datetime.now(timezone.utc)
    signals = []
    for index in range(8):
        signals.append(Signal(unit([1, 0, 0.02 * index]), 1, now - timedelta(days=1)))
        signals.append(Signal(unit([0, 1, 0.02 * index]), 1, now - timedelta(days=1)))
    slots = build_interests(signals, None, [], now)
    long_slots = [slot for slot in slots if slot.horizon == "long"]
    assert len(long_slots) == 2
    assert np.isclose(sum(slot.weight for slot in long_slots), 1)
    assert max(slot.embedding[0] for slot in long_slots) > 0.9
    assert max(slot.embedding[1] for slot in long_slots) > 0.9


def test_interest_profile_fallback_and_short_term_threshold():
    now = datetime.now(timezone.utc)
    profile = unit([1, 0, 0])
    fallback = build_interests([], profile, [], now)
    assert [(slot.horizon, slot.slot, slot.weight) for slot in fallback] == [("long", 0, 1.0)]

    two = [Signal(unit([1, 0, 0]), 1, now) for _ in range(2)]
    three = two + [Signal(unit([0.9, 0.1, 0]), 1, now)]
    assert not any(slot.horizon == "short" for slot in build_interests(two, None, [], now))
    short = [slot for slot in build_interests(three, None, [], now) if slot.horizon == "short"]
    assert len(short) == 1 and short[0].slot == 0


def test_arms_decay_and_global_aggregation_with_strength_cap():
    assert np.allclose(arms.decay_arm(3, 5), (1 + 2 * 0.97, 1 + 4 * 0.97))
    global_arms = arms.aggregate_global([("topic:a", 2, 3), ("topic:a", 4, 1)])
    assert global_arms["topic:a"] == (5, 3)
    capped = arms.aggregate_global([("source:x", 21, 31)])
    assert np.isclose(capped["source:x"][0] + capped["source:x"][1] - 2, 10)


def test_ltr_derives_all_outcome_labels_and_weights():
    now = datetime.now(timezone.utc)
    outcome = lambda kind, value, seconds: ltr.Outcome(kind, value, now + timedelta(seconds=seconds))
    assert ltr.derive_label([outcome("rating", 1, 1)]) == (1, 1.0, "rating")
    assert ltr.derive_label([outcome("rating", -1, 1)]) == (0, 1.0, "rating")
    assert ltr.derive_label([outcome("click", 1, 1)]) == (1, 0.4, "click")
    assert ltr.derive_label([outcome("expand", 1, 1)]) == (1, 0.4, "expand")
    assert ltr.derive_label([outcome("dwell", 31, 1)]) == (1, 0.4, "dwell")
    assert ltr.derive_label([outcome("dwell", 30, 1)]) is None
    assert ltr.derive_label([outcome("view", 8, 1)]) == (1, 0.4, "view")
    assert ltr.derive_label([outcome("view", 1.9, 1)]) == (0, 0.4, "view")
    assert ltr.derive_label([outcome("view", 4, 1)]) is None
    assert ltr.derive_label([outcome("view", 8, 1), outcome("rating", 1, 2)]) == (1, 1.0, "rating")
    assert ltr.derive_label([outcome("click", 1, 1), outcome("rating", -1, 2)]) == (1, 0.4, "click")


def test_ltr_keeps_only_the_first_impression_per_user_item_before_labeling():
    now = datetime(2025, 1, 1, tzinfo=timezone.utc)
    impressions = [
        (2, "user-a", 41, now, np.full(24, 2, dtype=np.float32)),
        (1, "user-a", 41, now, np.full(24, 1, dtype=np.float32)),
        (3, "user-a", 41, now + timedelta(minutes=1), np.full(24, 3, dtype=np.float32)),
        (4, "user-b", 41, now + timedelta(minutes=2), np.full(24, 4, dtype=np.float32)),
    ]
    feedback = [
        (1, now + timedelta(seconds=10), "rating", 1),
        (2, now + timedelta(seconds=20), "rating", -1),
        (3, now + timedelta(minutes=1, seconds=10), "rating", -1),
        (4, now + timedelta(minutes=2, seconds=10), "rating", -1),
    ]

    class Result:
        def __init__(self, rows):
            self.rows = rows

        def fetchall(self):
            return self.rows

    class Connection:
        def execute(self, query, params):
            if "select id, user_id, item_id, served_at, features" in query:
                return Result(impressions)
            assert params[0] == [1, 4]
            assert params[2] == [1, 4]
            return Result(feedback)

    rows = ltr._labeled_rows(Connection(), now + timedelta(days=1))

    assert len(rows) == 2
    assert [(row[0], row[1], row[2], row[4]) for row in rows] == [
        ("user-a", 41, now, 1),
        ("user-b", 41, now + timedelta(minutes=2), 0),
    ]
    assert np.all(rows[0][3] == 1)


def test_ltr_lightgbm_beats_linear_baseline_on_synthetic_preference():
    rng = np.random.default_rng(22)
    names = [
        "cos_long_max", "cos_long_wmean", "cos_short", "cos_profile", "cos_avoid",
        "age_hours_log", "arm_topic_mean", "arm_topic_n", "arm_area_mean", "arm_source_mean",
        "arm_source_n", "global_topic_mean", "pop_like_rate", "pop_readers_24h_log",
        "story_n_sources", "story_developing", "followee_likes", "has_image", "title_len_log",
        "kind_like_rate", "session_like_sim", "session_dislike_sim", "hour_of_day/24", "retrieval_source",
    ]
    X = rng.random((1800, len(names)), dtype=np.float32)
    X[:, names.index("arm_topic_mean")] = 0.5
    X[:, names.index("arm_source_mean")] = 0.5
    labels = (X[:, 0] + rng.normal(0, 0.12, len(X)) > 0.5).astype(np.int32)
    served_at = [datetime(2025, 1, 1, tzinfo=timezone.utc) + timedelta(minutes=index) for index in range(len(X))]
    users = [f"user-{index % 20}" for index in range(len(X))]
    result = ltr.train_evaluate(X, labels, np.ones(len(X)), users, served_at, names)
    assert result.metrics["auc_lgbm"] > 0.7
    assert result.metrics["auc_lgbm"] >= result.metrics["auc_linear"] - 0.02


def test_ltr_does_not_activate_with_insufficient_rows():
    rng = np.random.default_rng(1)
    names = [
        "cos_long_max", "cos_long_wmean", "cos_short", "cos_profile", "cos_avoid",
        "age_hours_log", "arm_topic_mean", "arm_topic_n", "arm_area_mean", "arm_source_mean",
        "arm_source_n", "global_topic_mean", "pop_like_rate", "pop_readers_24h_log",
        "story_n_sources", "story_developing", "followee_likes", "has_image", "title_len_log",
        "kind_like_rate", "session_like_sim", "session_dislike_sim", "hour_of_day/24", "retrieval_source",
    ]
    X = rng.random((100, len(names)))
    result = ltr.train_evaluate(
        X,
        np.arange(100) % 2,
        np.ones(100),
        ["user"] * 100,
        [datetime.now(timezone.utc) + timedelta(minutes=index) for index in range(100)],
        names,
    )
    assert result.model is None
    assert not result.activate
    assert result.n_train == 80
    assert result.n_validation == 20


def test_backfilled_story_older_than_48_hours_does_not_absorb_fresh_items():
    now = datetime.now(timezone.utc)
    items = [
        StoryItem(1, "Antiga", "fonte-a", now - timedelta(hours=60), unit([1, 0, 0])),
        StoryItem(2, "Nova", "fonte-b", now - timedelta(hours=1), unit([1, 0, 0])),
    ]
    assignments = cluster_items(items, [], now)
    assert assignments[0][1] is not assignments[1][1]
