import random

import numpy as np

from digall import music
from digall.sources import spotify

TRACK = {
    "id": "abc123",
    "name": "Águas de Março",
    "is_playable": True,
    "artists": [{"name": "Elis Regina"}, {"name": "Tom Jobim"}],
    "album": {
        "name": "Elis & Tom",
        "release_date": "1974-03",
        "images": [{"url": "small", "width": 64}, {"url": "big", "width": 640}, {"url": "mid", "width": 300}],
    },
}


def test_to_item_maps_spotify_track():
    it = spotify.to_item(TRACK, "bossa nova")
    assert it.kind == "music" and it.source == "spotify"
    assert it.url == "https://open.spotify.com/track/abc123"
    assert it.title == "Águas de Março" and it.author == "Elis Regina, Tom Jobim"
    assert it.image_url == "big"  # maior capa
    assert it.published_at.year == 1974 and it.published_at.month == 3
    assert it.summary.startswith("bossa nova.") and "Elis & Tom (1974)" in it.summary


def test_to_item_tolerates_missing_fields():
    it = spotify.to_item({"id": "x", "name": "Faixa"}, "jazz")
    assert it.author == "" and it.image_url is None and it.published_at is None


def test_primary_artist_and_tag():
    assert music.primary_artist("Caetano Veloso, Gilberto Gil") == "caetano veloso"
    assert music.primary_artist("Simon & Garfunkel") == "simon"
    assert music.primary_artist(None) == ""
    assert music.tag_of("jazz. Álbum: Kind of Blue (1959)") == "jazz"


def test_pick_tracks_best_first_and_one_per_artist():
    scores = np.array([0.9, 0.85, 0.5, 0.4])
    artists = ["A", "A, B", "C", "D"]  # as duas melhores são do mesmo artista principal
    picks = music.pick_tracks(scores, artists, 3, 0.0, np.random.default_rng(0))
    assert [i for i, _, _ in picks] == [0, 2, 3]
    assert not any(e for _, _, e in picks)


def test_pick_tracks_returns_fewer_when_not_enough_artists():
    picks = music.pick_tracks(np.array([0.9, 0.8]), ["A", "A"], 3, 0.0, np.random.default_rng(0))
    assert len(picks) == 1


def test_pick_tracks_explore_never_picks_top_and_flags_it():
    scores = np.linspace(1, 0, 30)
    artists = [f"artista {i}" for i in range(30)]
    picks = music.pick_tracks(scores, artists, 1, 1.0, np.random.default_rng(3))
    (i, _, explore), = picks
    assert explore and i != 0


def test_build_queries_uses_defaults_without_taste():
    qs = music.build_queries(music.Taste(), ["jazz", "samba"], random.Random(1), 6)
    assert {tag for _, tag in qs} == {"jazz", "samba"}
    assert all(q.startswith('genre:"') for q, _ in qs)


def test_build_queries_prefers_own_genres_and_similar_artists():
    taste = music.Taste(genres=["mpb"], artists=["Elis Regina"])
    qs = music.build_queries(taste, ["jazz"], random.Random(1), 6, similar=lambda a: ["Gal Costa", "Maria Bethânia"])
    tags = [t for _, t in qs]
    assert "parecido com Elis Regina" in tags and "mpb" in tags and "jazz" not in tags
    assert ('artist:"Gal Costa"', "parecido com Elis Regina") in qs


def test_taste_vector_moves_toward_likes_and_away_from_dislikes():
    rng = np.random.default_rng(0)
    like, dislike = (v / np.linalg.norm(v) for v in rng.normal(size=(2, 384)))
    t = music.Taste(liked_vecs=[like], disliked_vecs=[dislike])
    q = music.taste_vector(t)
    assert q @ like > 0.5 and q @ dislike < 0
    assert music.taste_vector(music.Taste()) is None


class FakeResp:
    def __init__(self, status=200, body=None, headers=None):
        self.status_code, self._body, self.headers = status, body or {}, headers or {}

    def json(self):
        return self._body

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(self.status_code)


class FakeHttp:
    def __init__(self, post, get):
        self._post, self._get, self.calls = post, get, []

    def post(self, url, **kw):
        self.calls.append(("POST", url, kw))
        return self._post(url, **kw)

    def get(self, url, **kw):
        self.calls.append(("GET", url, kw))
        return self._get(url, **kw)


def test_search_requests_max_10_in_market_and_drops_unplayable():
    http = FakeHttp(
        post=lambda url, **kw: FakeResp(body={"access_token": "tok", "expires_in": 3600}),
        get=lambda url, **kw: FakeResp(body={"tracks": {"items": [TRACK, {**TRACK, "id": "bad", "is_playable": False}, None]}}),
    )
    sp = spotify.Spotify("id", "secret", market="BR", session=http)
    tracks = sp.search_tracks('genre:"jazz"', offset=7)
    assert [t["id"] for t in tracks] == ["abc123"]
    _, url, kw = http.calls[-1]
    assert url.endswith("/search") and kw["params"]["limit"] == 10 and kw["params"]["offset"] == 7
    assert kw["params"]["market"] == "BR" and kw["headers"]["Authorization"] == "Bearer tok"
    # o token do app é reaproveitado entre buscas
    sp.search_tracks("x")
    assert sum(1 for c in http.calls if c[0] == "POST") == 1


def test_user_token_reports_rotation_and_revocation():
    import pytest

    http = FakeHttp(post=lambda url, **kw: FakeResp(body={"access_token": "a", "refresh_token": "new"}), get=None)
    assert spotify.Spotify("i", "s", session=http).user_token("old") == ("a", "new")
    http = FakeHttp(post=lambda url, **kw: FakeResp(body={"access_token": "a"}), get=None)
    assert spotify.Spotify("i", "s", session=http).user_token("old") == ("a", None)
    http = FakeHttp(post=lambda url, **kw: FakeResp(400, {"error": "invalid_grant"}), get=None)
    with pytest.raises(spotify.Revoked):
        spotify.Spotify("i", "s", session=http).user_token("old")
