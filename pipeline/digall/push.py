"""Envio de notificações Web Push sem serviço externo.

Precisa de um par de chaves VAPID: a pública vai para a Vercel (NEXT_PUBLIC_VAPID_PUBLIC_KEY) e a
privada para os secrets do GitHub (VAPID_PRIVATE_KEY). Sem a chave privada, o envio é pulado.
"""
from __future__ import annotations

import json
import logging
import os
from collections.abc import Callable

log = logging.getLogger(__name__)


def social_line(shares: int, followers: int) -> str:
    """'+2 digs recebidos, 1 novo seguidor' (vazio se não houver nada)."""
    parts = []
    if shares:
        parts.append(f"+{shares} dig{'s' if shares > 1 else ''} recebido{'s' if shares > 1 else ''}")
    if followers:
        parts.append(f"{followers} novo{'s' if followers > 1 else ''} seguidor{'es' if followers > 1 else ''}")
    return ", ".join(parts)


def message(titles: list[str], social: tuple[int, int] | None = None) -> dict:
    """Payload que o service worker do app mostra (título, corpo, link). `social` = (recebidos, seguidores novos)."""
    n = len(titles)
    body = " · ".join(t[:60] for t in titles[:2]) if titles else "Seu digest de hoje está pronto."
    extra = social_line(*social) if social else ""
    if extra:
        body = f"{extra} · {body}"
    return {
        "title": f"Seu digest chegou: {n} {'item' if n == 1 else 'itens'}" if n else "Seu digest chegou",
        "body": body,
        "url": "/",
        "tag": "digest-diario",
    }


def send_all(
    subs: list[tuple],
    payloads: dict[str, dict],
    on_sent: Callable[[str], None] | None = None,
) -> list[int]:
    """Envia para cada inscrição; devolve os ids de inscrições expiradas (para apagar).

    subs: [(id, user_id, endpoint, p256dh, auth)] · payloads: {user_id: payload}
    """
    key = os.environ.get("VAPID_PRIVATE_KEY", "").strip()
    if not key or not subs:
        if subs:
            log.info("push: VAPID_PRIVATE_KEY não definida; notificações puladas")
        return []
    from pywebpush import WebPushException, webpush  # import tardio: só quem usa push precisa

    # VAPID_SUBJECT vazia (variável não definida no GitHub chega como "") cai no padrão, não vira claim vazio
    claims = {"sub": os.environ.get("VAPID_SUBJECT", "").strip() or "mailto:digall@example.com"}
    expired, sent = [], 0
    for sid, uid, endpoint, p256dh, auth in subs:
        payload = payloads.get(str(uid))
        if not payload:
            continue
        try:
            webpush(
                subscription_info={"endpoint": endpoint, "keys": {"p256dh": p256dh, "auth": auth}},
                data=json.dumps(payload),
                vapid_private_key=key,
                vapid_claims=dict(claims),
                ttl=12 * 3600,
            )
            sent += 1
            if on_sent:
                on_sent(str(uid))
        except WebPushException as e:
            status = getattr(e.response, "status_code", None)
            if status in (404, 410):  # inscrição revogada ou expirada
                expired.append(sid)
            else:
                log.warning("push falhou (%s): %s", status, e)
        except Exception:  # um erro de envio não pode derrubar o digest do dia
            log.exception("push falhou para %s", uid)
    log.info("push: %d enviados, %d inscrições expiradas", sent, len(expired))
    return expired
