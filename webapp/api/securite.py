"""Protection contre les requêtes venant d'une autre page web (CSRF / détournement de WebSocket).

Un navigateur envoie toujours l'en-tête Origin pour une WebSocket et pour une requête d'écriture inter-sites : si
l'origine n'est pas celle de la page servie par ce serveur, on refuse. Les clients hors navigateur (curl, tests,
scripts) n'envoient pas Origin et passent. Ce n'est pas une authentification : le réseau reste de confiance.
"""
from __future__ import annotations

from urllib.parse import urlparse


def origine_autorisee(origin: str | None, host: str | None) -> bool:
    if origin is None:
        return True
    if origin == "null" or not host:
        return False
    return urlparse(origin).netloc == host
