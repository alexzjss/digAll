from datetime import date, datetime, timezone
import json

from digall import db, notify, push
from digall.notify import (
    DEFAULT_MINUTE,
    circular_median,
    digest_reading_day,
    digest_slot,
    due_notifications,
    preferred_minute,
)


def test_circular_median_keeps_times_near_midnight_together():
    assert circular_median([23 * 60 + 50, 10, 15]) == 10
    assert circular_median([0, 23 * 60 + 55, 5]) == 0


def test_preferred_hour_uses_0730_until_three_open_days_exist():
    assert preferred_minute([], "America/Sao_Paulo") == DEFAULT_MINUTE
    opens = [
        datetime(2025, 1, 1, 2, 50, tzinfo=timezone.utc),
        datetime(2025, 1, 2, 3, 10, tzinfo=timezone.utc),
        datetime(2025, 1, 3, 3, 15, tzinfo=timezone.utc),
    ]
    assert preferred_minute(opens, "America/Sao_Paulo") == 10


def test_digest_is_sent_only_at_preferred_slot_when_not_opened_or_sent():
    preferred = 7 * 60 + 30
    at_slot = datetime(2025, 1, 1, 7, 5)
    assert digest_slot(preferred) == 7
    assert due_notifications(at_slot, None, set(), 0, False, preferred) == ["digest"]
    assert due_notifications(at_slot, None, {"digest"}, 0, False, preferred) == []
    assert due_notifications(at_slot, None, {"streak_reminder"}, 0, False, preferred) == []
    assert due_notifications(at_slot, at_slot, set(), 0, False, preferred) == []
    assert due_notifications(at_slot.replace(hour=8), None, set(), 0, False, preferred) == []


def test_midnight_digest_uses_next_reading_day_after_an_earlier_evening_open():
    preferred = 5
    at_slot = datetime(2025, 1, 1, 23, 5)
    earlier_evening_open = datetime(2025, 1, 1, 20, 30)
    reading_day = digest_reading_day(at_slot, preferred)
    first_open = earlier_evening_open if earlier_evening_open.date() == reading_day else None

    assert digest_slot(preferred) == 23
    assert reading_day == date(2025, 1, 2)
    assert due_notifications(at_slot, first_open, set(), 0, False, preferred) == ["digest"]


def test_twenty_hour_reminder_requires_three_day_streak_and_incomplete_day():
    preferred = DEFAULT_MINUTE
    at_twenty = datetime(2025, 1, 1, 20, 5)
    assert due_notifications(at_twenty, None, set(), 3, False, preferred) == ["streak_reminder"]
    assert due_notifications(at_twenty, None, set(), 2, False, preferred) == []
    assert due_notifications(at_twenty, None, set(), 3, True, preferred) == []
    assert due_notifications(at_twenty.replace(hour=19), None, set(), 3, False, preferred) == []


def test_daily_dedup_and_two_send_limit_apply_across_notification_kinds():
    at_twenty = datetime(2025, 1, 1, 20, 5)
    assert due_notifications(at_twenty, None, {"digest"}, 3, False, DEFAULT_MINUTE) == ["streak_reminder"]
    assert due_notifications(at_twenty, None, {"digest", "streak_reminder"}, 3, False, DEFAULT_MINUTE) == []


def test_expo_push_batches_and_deletes_device_not_registered_tokens(monkeypatch):
    requests = []

    class Response:
        def __enter__(self):
            return self

        def __exit__(self, *_):
            return None

        def read(self):
            return json.dumps(
                {
                    "data": [
                        {"status": "ok", "id": "ticket-ok"},
                        {"status": "error", "details": {"error": "DeviceNotRegistered"}},
                    ]
                }
            ).encode()

    def fake_urlopen(request, timeout):
        requests.append((request, timeout))
        return Response()

    class Result:
        def __init__(self, rows=()):
            self.rows = list(rows)

        def fetchall(self):
            return self.rows

        def fetchone(self):
            return self.rows[0] if self.rows else None

    class Connection:
        def __init__(self):
            self.statements = []

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return None

        def execute(self, sql, params=None):
            self.statements.append((sql, params))
            if "select distinct p.id" in sql:
                return Result([("user-1", "UTC")])
            if "select user_id, first_open" in sql:
                return Result()
            if "select first_open from public.daily_activity" in sql:
                return Result()
            if "select kind from public.notifications_log" in sql:
                return Result()
            if "select s.title, s.n_sources" in sql:
                return Result([("História de hoje", 2)])
            return Result()

        def commit(self):
            pass

    conn = Connection()
    tokens = [
        ("ExponentPushToken[good]", "user-1"),
        ("ExponentPushToken[expired]", "user-1"),
    ]
    monkeypatch.setattr(push, "urlopen", fake_urlopen)
    monkeypatch.setattr(db, "connect", lambda: conn)
    monkeypatch.setattr(db, "push_subscriptions", lambda _conn: [])
    monkeypatch.setattr(db, "expo_push_tokens", lambda _conn: tokens)

    notify.run(datetime(2025, 1, 1, 7, 5, tzinfo=timezone.utc))

    request, timeout = requests[0]
    messages = json.loads(request.data)
    assert request.full_url == "https://exp.host/--/api/v2/push/send"
    assert timeout == 15
    assert [message["to"] for message in messages] == [token for token, _ in tokens]
    assert messages[0]["data"]["tag"] == "digest-habitual"
    assert not request.has_header("Authorization")
    delete = next((sql, params) for sql, params in conn.statements if "delete from public.expo_push_tokens" in sql)
    assert delete[1] == (["ExponentPushToken[expired]"],)
    logged = [params for sql, params in conn.statements if "insert into public.notifications_log" in sql]
    assert len(logged) == 1
