from datetime import date, datetime, timezone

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
