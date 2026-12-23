"""Application-level AES-256-GCM for clinical text and files."""
import base64
import json
import os
from functools import lru_cache

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from .config import settings


@lru_cache
def _cipher() -> AESGCM:
    key = base64.b64decode(settings().data_encryption_key)
    if len(key) != 32:
        raise RuntimeError("DATA_ENCRYPTION_KEY must be 32 bytes, base64 encoded")
    return AESGCM(key)


def enc_bytes(data: bytes) -> bytes:
    nonce = os.urandom(12)
    return nonce + _cipher().encrypt(nonce, data, None)


def dec_bytes(data: bytes) -> bytes:
    data = bytes(data)
    return _cipher().decrypt(data[:12], data[12:], None)


def enc(text: str) -> str:
    return base64.b64encode(enc_bytes(text.encode())).decode()


def dec(text: str | None) -> str:
    return dec_bytes(base64.b64decode(text)).decode() if text else ""


def enc_json(value) -> str:
    return enc(json.dumps(value, ensure_ascii=False, sort_keys=True))


def dec_json(text: str):
    return json.loads(dec(text))
