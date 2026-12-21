from __future__ import annotations

GLOBAL_STRENGTH_CAP = 10.0
DAILY_DECAY = 0.97


def decay_arm(alpha: float, beta: float) -> tuple[float, float]:
    return 1 + (alpha - 1) * DAILY_DECAY, 1 + (beta - 1) * DAILY_DECAY


def aggregate_global(rows) -> dict[str, tuple[float, float]]:
    totals: dict[str, list[float]] = {}
    for arm, alpha, beta in rows:
        total = totals.setdefault(arm, [0.0, 0.0])
        total[0] += max(0.0, float(alpha) - 1)
        total[1] += max(0.0, float(beta) - 1)
    strength = sum(alpha + beta for alpha, beta in totals.values())
    scale = min(1.0, GLOBAL_STRENGTH_CAP / strength) if strength else 1.0
    return {
        arm: (1 + alpha * scale, 1 + beta * scale)
        for arm, (alpha, beta) in totals.items()
    }


def run(conn) -> int:
    conn.execute(
        """update public.user_arms
              set alpha = 1 + (alpha - 1) * %s,
                  beta = 1 + (beta - 1) * %s,
                  updated_at = now()""",
        (DAILY_DECAY, DAILY_DECAY),
    )
    global_arms = aggregate_global(
        conn.execute("select arm, alpha, beta from public.user_arms").fetchall()
    )
    conn.execute("delete from public.global_arms")
    with conn.cursor() as cur:
        cur.executemany(
            "insert into public.global_arms (arm, alpha, beta, updated_at) values (%s, %s, %s, now())",
            [(arm, alpha, beta) for arm, (alpha, beta) in global_arms.items()],
        )
    return len(global_arms)
