"""S3 / MinIO object storage wrapper using boto3."""

from __future__ import annotations

import asyncio
from typing import Any

import boto3
from botocore.client import Config
from botocore.exceptions import ClientError

from app.core.config import Settings


class MinIOStore:
    """Async-friendly MinIO object storage client for raw uploaded documents."""

    def __init__(self, settings: Settings) -> None:
        self._bucket = settings.minio_bucket
        self._client = boto3.client(
            "s3",
            endpoint_url=settings.minio_endpoint,
            aws_access_key_id=settings.minio_root_user,
            aws_secret_access_key=settings.minio_root_password,
            region_name=settings.minio_region,
            use_ssl=settings.minio_use_ssl,
            config=Config(signature_version="s3v4"),
        )
        self._bucket_verified = False

    def _ensure_bucket_sync(self) -> None:
        if self._bucket_verified:
            return
        try:
            self._client.head_bucket(Bucket=self._bucket)
        except ClientError:
            self._client.create_bucket(Bucket=self._bucket)
        self._bucket_verified = True

    def _upload_sync(self, file_key: str, data: bytes, content_type: str) -> dict[str, Any]:
        self._ensure_bucket_sync()
        return self._client.put_object(
            Bucket=self._bucket,
            Key=file_key,
            Body=data,
            ContentType=content_type,
        )

    async def upload_bytes(
        self, *, file_key: str, data: bytes, content_type: str
    ) -> None:
        await asyncio.to_thread(self._upload_sync, file_key, data, content_type)
