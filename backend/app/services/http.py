from __future__ import annotations

import httpx

from app.config import get_settings

settings = get_settings()


class ProviderError(RuntimeError):
    """An external data provider was unreachable or returned an error."""


async def get_json(url: str, params: dict | None = None, timeout: float = 15.0, headers: dict | None = None):
    if settings.offline_mode:
        raise ProviderError("OFFLINE_MODE is enabled")
    hdrs = {"User-Agent": settings.http_user_agent, **(headers or {})}
    try:
        async with httpx.AsyncClient(timeout=timeout, headers=hdrs, follow_redirects=True) as client:
            r = await client.get(url, params=params)
            r.raise_for_status()
            return r.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise ProviderError(f"{url.split('/')[2]}: {exc}") from exc


async def post_form_json(url: str, data: dict, timeout: float = 40.0, auth=None, headers: dict | None = None):
    if settings.offline_mode:
        raise ProviderError("OFFLINE_MODE is enabled")
    hdrs = {"User-Agent": settings.http_user_agent, **(headers or {})}
    try:
        async with httpx.AsyncClient(timeout=timeout, headers=hdrs) as client:
            r = await client.post(url, data=data, auth=auth)
            r.raise_for_status()
            return r.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise ProviderError(f"{url.split('/')[2]}: {exc}") from exc
