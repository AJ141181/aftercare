"""Asset storage. Uses Backblaze B2 (S3 API) when credentials are present —
including COMPLIANCE Object Lock on the final packet — otherwise writes to a
local directory served at /files/* so the app runs with no cloud setup."""
from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from .config import config


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


@dataclass
class PutResult:
    key: str
    url: str
    size_bytes: int
    sha256: str
    locked: bool


class _B2Storage:
    def __init__(self) -> None:
        import boto3  # imported lazily so local mode needs no boto3

        self._s3 = boto3.client(
            "s3",
            region_name=config.b2_region,
            endpoint_url=config.b2_endpoint,
            aws_access_key_id=config.b2_key_id,
            aws_secret_access_key=config.b2_app_key,
        )
        self._bucket = config.b2_bucket

    def _durable_url(self, key: str) -> str:
        if config.b2_public_host:
            return f"{config.b2_public_host}/file/{self._bucket}/{key}"
        # No public host: fall back to a 7-day presigned URL.
        return self._s3.generate_presigned_url(
            "get_object",
            Params={"Bucket": self._bucket, "Key": key},
            ExpiresIn=7 * 24 * 3600,
        )

    def put(self, key: str, data: bytes, content_type: str, *, lock: bool = False) -> PutResult:
        extra: dict = {"ContentType": content_type}
        locked = False
        if lock:
            retain = datetime.now(timezone.utc) + timedelta(days=365 * config.object_lock_years)
            extra["ObjectLockMode"] = "COMPLIANCE"
            extra["ObjectLockRetainUntilDate"] = retain
            locked = True
        self._s3.put_object(Bucket=self._bucket, Key=key, Body=data, **extra)
        return PutResult(key, self._durable_url(key), len(data), sha256_hex(data), locked)

    def download(self, key: str) -> bytes:
        obj = self._s3.get_object(Bucket=self._bucket, Key=key)
        return obj["Body"].read()

    def delete(self, key: str) -> None:
        self._s3.delete_object(Bucket=self._bucket, Key=key)


class _LocalStorage:
    def __init__(self) -> None:
        self._root = config.storage_dir
        self._root.mkdir(parents=True, exist_ok=True)

    def _path(self, key: str):
        p = self._root / key
        p.parent.mkdir(parents=True, exist_ok=True)
        return p

    def put(self, key: str, data: bytes, content_type: str, *, lock: bool = False) -> PutResult:
        self._path(key).write_bytes(data)
        url = f"{config.public_base_url}/files/{key}"
        # Object Lock is a B2 feature; locally it's a no-op (reflected as locked=False).
        return PutResult(key, url, len(data), sha256_hex(data), locked=False)

    def download(self, key: str) -> bytes:
        return self._path(key).read_bytes()

    def delete(self, key: str) -> None:
        p = self._path(key)
        if p.exists():
            p.unlink()


class Storage:
    """Facade selecting the backend at import time."""

    def __init__(self) -> None:
        self._backend = _B2Storage() if config.use_b2 else _LocalStorage()
        self.bucket = config.b2_bucket if config.use_b2 else "local"

    def put(self, key, data, content_type, *, lock=False) -> PutResult:
        return self._backend.put(key, data, content_type, lock=lock)

    def download(self, key: str) -> bytes:
        return self._backend.download(key)

    def delete(self, key: str) -> None:
        self._backend.delete(key)

    def verify(self, key: str, expected_sha256: str) -> tuple[bool, str]:
        computed = sha256_hex(self.download(key))
        return computed == expected_sha256, computed


storage = Storage()
