from unittest.mock import Mock, call

from digall import enrich


def response(status=200, content_type="image/jpeg", body=b"", length="12000"):
    result = Mock()
    result.status_code = status
    result.headers = {"content-type": content_type, "content-length": length}
    result.encoding = "utf-8"
    result.iter_content.return_value = iter([body])
    return result


def test_news_uses_twitter_image_when_open_graph_is_missing(monkeypatch):
    page = response(content_type="text/html", body=b'<meta name="twitter:image" content="/cover.jpg">')
    monkeypatch.setattr(enrich.requests, "get", Mock(return_value=page))

    assert enrich.og_image("https://example.org/article") == "https://example.org/cover.jpg"


def test_arxiv_uses_the_first_image_inside_a_figure(monkeypatch):
    page = response(
        content_type="text/html",
        body=b'<img src="/ignored.jpg"><figure><img src="../figures/first.png"></figure>'
        b'<figure><img src="/figures/second.png"></figure>',
    )
    monkeypatch.setattr(enrich.requests, "get", Mock(return_value=page))

    assert enrich.arxiv_figure_image("https://arxiv.org/abs/2401.01234v2") == "https://arxiv.org/figures/first.png"


def test_arxiv_returns_none_when_the_page_has_no_figure_image(monkeypatch):
    page = response(content_type="text/html", body=b"<html><body><p>No figure.</p></body></html>")
    monkeypatch.setattr(enrich.requests, "get", Mock(return_value=page))

    assert enrich.arxiv_figure_image("https://arxiv.org/abs/2401.01234") is None


def test_youtube_prefers_max_resolution_thumbnail(monkeypatch):
    get = Mock(return_value=response())
    monkeypatch.setattr(enrich.requests, "get", get)

    assert enrich.youtube_thumbnail("https://youtu.be/abc123") == "https://i.ytimg.com/vi/abc123/maxresdefault.jpg"
    get.assert_called_once()


def test_youtube_falls_back_to_hq_when_max_resolution_is_missing(monkeypatch):
    get = Mock(side_effect=[response(status=404), response()])
    monkeypatch.setattr(enrich.requests, "get", get)

    assert enrich.youtube_thumbnail("https://www.youtube.com/watch?v=abc123") == "https://i.ytimg.com/vi/abc123/hqdefault.jpg"
    assert get.call_args_list == [
        call("https://i.ytimg.com/vi/abc123/maxresdefault.jpg", headers={"User-Agent": enrich.UA}, timeout=6.0, stream=True),
        call("https://i.ytimg.com/vi/abc123/hqdefault.jpg", headers={"User-Agent": enrich.UA}, timeout=6.0, stream=True),
    ]


def test_gutenberg_cover_is_returned_only_when_the_image_exists(monkeypatch):
    get = Mock(side_effect=[response(), response(status=404)])
    monkeypatch.setattr(enrich.requests, "get", get)

    assert enrich.gutenberg_cover("https://www.gutenberg.org/ebooks/84#t-abc") == (
        "https://www.gutenberg.org/cache/epub/84/pg84.cover.medium.jpg"
    )
    assert enrich.gutenberg_cover("https://www.gutenberg.org/ebooks/999") is None
