"""Envia notificações no horário habitual de leitura e protege sequências em risco."""
from __future__ import annotations

import logging
import os
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from digall import db, push

log = logging.getLogger(__name__)
DEFAULT_MINUTE = 7 * 60 + 30
LOOKBACK_DAYS = 21


def circular_median(minutes: list[int]) -> int | None:
    """Medoide circular em minutos do dia; evita deslocar horários próximos da meia-noite."""
    values = [value % 1440 for value in minutes]
    if not values:
        return None
    return min(
        values,
        key=lambda candidate: (
            sum(min(abs(candidate - value), 1440 - abs(candidate - value)) for value in values),
            candidate,
        ),
    )


def preferred_minute(first_opens: list[datetime], timezone_name: str) -> int:
    if len(first_opens) < 3:
        return DEFAULT_MINUTE
    tz = _timezone(timezone_name)
    minutes = [opened.astimezone(tz).hour * 60 + opened.astimezone(tz).minute for opened in first_opens]
    median = circular_median(minutes)
    return DEFAULT_MINUTE if median is None else median


def digest_slot(preferred: int) -> int:
    return ((preferred - 10) % 1440) // 60


def digest_reading_day(local_now: datetime, preferred: int) -> date:
    day = local_now.date()
    if preferred < 10 and local_now.hour == digest_slot(preferred):
        return day + timedelta(days=1)
    return day


def due_notifications(
    now: datetime,
    first_open: datetime | None,
    sent_kinds: set[str],
    streak: int,
    today_done: bool,
    preferred: int,
) -> list[str]:
    if len(sent_kinds) >= 2:
        return []
    due: list[str] = []
    if now.hour == digest_slot(preferred) and first_open is None and not sent_kinds:
        due.append("digest")
    if (
        now.hour == 20
        and streak >= 3
        and not today_done
        and "streak_reminder" not in sent_kinds
        and len(sent_kinds) + len(due) < 2
    ):
        due.append("streak_reminder")
    return due


def _timezone(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name)
    except ZoneInfoNotFoundError:
        return ZoneInfo("America/Sao_Paulo")


def _streak_for_user(conn, user_id: str) -> dict:
    conn.execute("select set_config('request.jwt.claim.sub', %s, true)", (user_id,))
    result = conn.execute("select public.my_streak()").fetchone()
    conn.commit()
    return result[0]


def _story_for_user(conn, user_id: str):
    conn.execute("select set_config('request.jwt.claim.sub', %s, true)", (user_id,))
    story = conn.execute(
        """select s.title, s.n_sources
             from public.stories s
             left join lateral (
               select min(s.centroid <=> ui.embedding) as distance
                 from public.user_interests ui
                where ui.user_id = %s and ui.horizon = 'long'
             ) interest on true
             join lateral public.rank_candidate_context(array[s.rep_item_id]) context on true
            where s.last_seen >= now() - interval '48 hours'
              and s.rep_item_id is not null
            order by context.story_hot desc, interest.distance nulls last, s.last_seen desc, s.id desc
            limit 1""",
        (user_id,),
    ).fetchone()
    conn.commit()
    return story


def _digest_message(story) -> dict | None:
    if not story:
        return None
    title, sources = story
    prefix = "Ao vivo" if sources >= 2 else "Uma história para você"
    return {
        "title": f"{prefix}: {title[:100]}",
        "body": "Há novidades no seu feed de hoje. Abra o digAll para acompanhar.",
        "url": "/",
        "tag": "digest-habitual",
    }


def _reminder_message(streak: int) -> dict:
    return {
        "title": f"Sua sequência de {streak} dias termina à meia-noite 🔥",
        "body": "Veja cinco itens ou conclua as histórias para manter sua sequência.",
        "url": "/",
        "tag": "streak-reminder",
    }


def run(now: datetime | None = None) -> None:
    now = now or datetime.now(timezone.utc)
    with db.connect() as conn:
        subscriptions = db.push_subscriptions(conn)
        expo_tokens = db.expo_push_tokens(conn)
        if not subscriptions and not expo_tokens:
            log.info("notify: nenhuma inscrição ativa")
            return

        subs_by_user: dict[str, list[tuple]] = defaultdict(list)
        for subscription in subscriptions:
            subs_by_user[str(subscription[1])].append(subscription)
        expo_by_user: dict[str, list[tuple[str, str]]] = defaultdict(list)
        for token, user_id in expo_tokens:
            expo_by_user[str(user_id)].append((token, str(user_id)))

        profiles = conn.execute(
            """select distinct p.id, coalesce(nullif(p.tz, ''), 'America/Sao_Paulo')
                 from public.profiles p
                where exists (select 1 from public.push_subscriptions ps where ps.user_id = p.id)
                   or exists (select 1 from public.expo_push_tokens ep where ep.user_id = p.id)"""
        ).fetchall()
        open_rows = conn.execute(
            """select user_id, first_open
                 from public.daily_activity
                where first_open >= now() - make_interval(days => %s)""",
            (LOOKBACK_DAYS,),
        ).fetchall()
        opens_by_user: dict[str, list[datetime]] = defaultdict(list)
        for user_id, opened in open_rows:
            opens_by_user[str(user_id)].append(opened)

        due_by_kind: dict[str, dict[str, dict]] = defaultdict(dict)
        days_by_user: dict[str, date] = {}
        for user_id, timezone_name in profiles:
            uid = str(user_id)
            tz = _timezone(timezone_name)
            local_now = now.astimezone(tz)
            preferred = preferred_minute(opens_by_user[uid], timezone_name)
            day = digest_reading_day(local_now, preferred)
            days_by_user[uid] = day
            activity = conn.execute(
                "select first_open from public.daily_activity where user_id = %s and day = %s",
                (user_id, day),
            ).fetchone()
            first_open = activity[0] if activity else None
            sent_rows = conn.execute(
                "select kind from public.notifications_log where user_id = %s and day = %s",
                (user_id, day),
            ).fetchall()
            sent_kinds = {row[0] for row in sent_rows}
            streak = _streak_for_user(conn, uid) if local_now.hour == 20 else {"current": 0, "today_done": False}
            due = due_notifications(
                local_now,
                first_open,
                sent_kinds,
                streak["current"],
                streak["today_done"],
                preferred,
            )
            for kind in due:
                message = _digest_message(_story_for_user(conn, uid)) if kind == "digest" else _reminder_message(streak["current"])
                if message:
                    due_by_kind[kind][uid] = message

        expired: list[int] = []
        expired_expo: list[str] = []
        sent: list[tuple[str, str]] = []
        for kind, payloads in due_by_kind.items():
            eligible = [sub for uid in payloads for sub in subs_by_user[uid]]
            expired.extend(
                push.send_all(
                    eligible,
                    payloads,
                    on_sent=lambda uid, notification_kind=kind: sent.append((uid, notification_kind)),
                )
            )
            eligible_expo = [token for uid in payloads for token in expo_by_user[uid]]
            expired_expo.extend(
                push.send_expo(
                    eligible_expo,
                    payloads,
                    on_sent=lambda uid, notification_kind=kind: sent.append((uid, notification_kind)),
                )
            )
        db.delete_push_subscriptions(conn, expired)
        db.delete_expo_push_tokens(conn, expired_expo)
        for uid, kind in set(sent):
            conn.execute(
                """insert into public.notifications_log (user_id, kind, day)
                   values (%s, %s, %s) on conflict (user_id, kind, day) do nothing""",
                (uid, kind, days_by_user[uid]),
            )
        conn.commit()
        log.info("notify: %d notificações registradas", len(set(sent)))


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    if not os.environ.get("DATABASE_URL"):
        raise RuntimeError("DATABASE_URL não configurada")
    run()


if __name__ == "__main__":
    main()
