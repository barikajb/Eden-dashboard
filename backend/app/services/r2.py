"""Minimal Cloudflare R2 upload (S3 PutObject, AWS Signature V4) for the API server.

The video worker uses boto3, but the 512 MB Render instance only needs to publish a few kB of HTML
when a rep edits a demo, so this signs the request by hand over the shared httpx client instead
of loading botocore.
"""

import hashlib
import hmac
import re
from datetime import datetime, timezone
from urllib.parse import quote

import httpx

from ..config import get_settings


class R2NotConfigured(RuntimeError):
    pass


def _hmac(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode(), hashlib.sha256).digest()


def account_id() -> str:
    match = re.search(r"[0-9a-fA-F]{32}", get_settings().r2_account_id or "")
    if not match:
        raise R2NotConfigured("R2_ACCOUNT_ID isn't set on the server")
    return match.group(0).lower()


def signed_put_headers(*, host: str, path: str, body: bytes, content_type: str, cache_control: str,
                       access_key: str, secret_key: str, now: datetime | None = None) -> dict[str, str]:
    """Headers for a SigV4-signed PUT (region 'auto', service 's3', path-style URL)."""
    now = now or datetime.now(timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date = amz_date[:8]
    payload_hash = hashlib.sha256(body).hexdigest()
    headers = {
        "cache-control": cache_control,
        "content-type": content_type,
        "host": host,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
    }
    signed = ";".join(sorted(headers))
    canonical = "\n".join([
        "PUT",
        path,
        "",
        "".join(f"{k}:{headers[k]}\n" for k in sorted(headers)),
        signed,
        payload_hash,
    ])
    scope = f"{date}/auto/s3/aws4_request"
    to_sign = "\n".join(["AWS4-HMAC-SHA256", amz_date, scope, hashlib.sha256(canonical.encode()).hexdigest()])
    key = _hmac(_hmac(_hmac(_hmac(("AWS4" + secret_key).encode(), date), "auto"), "s3"), "aws4_request")
    signature = hmac.new(key, to_sign.encode(), hashlib.sha256).hexdigest()
    headers["authorization"] = f"AWS4-HMAC-SHA256 Credential={access_key}/{scope}, SignedHeaders={signed}, Signature={signature}"
    del headers["host"]  # httpx sets it from the URL
    return headers


async def put_object(client: httpx.AsyncClient, key: str, body: bytes, *, content_type: str,
                     cache_control: str = "public, max-age=60") -> None:
    s = get_settings()
    if not (s.r2_access_key_id and s.r2_secret_access_key and s.r2_bucket):
        raise R2NotConfigured("R2 keys aren't set on the server")
    host = f"{account_id()}.r2.cloudflarestorage.com"
    path = "/" + quote(s.r2_bucket, safe="") + "/" + quote(key, safe="/-_.~")
    headers = signed_put_headers(
        host=host, path=path, body=body, content_type=content_type, cache_control=cache_control,
        access_key=s.r2_access_key_id.strip(), secret_key=s.r2_secret_access_key.strip(),
    )
    resp = await client.put(f"https://{host}{path}", content=body, headers=headers, timeout=30)
    if resp.status_code != 200:
        raise RuntimeError(f"R2 upload failed ({resp.status_code}): {resp.text[:200]}")
