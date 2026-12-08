"""Demo video worker: run by .github/workflows/demo-video.yml (python -m app.demo_worker).

Claims queued demo jobs from the API one at a time, builds each demo site + walkthrough video
(services/demo_video_agent.py), uploads them to Cloudflare R2 and reports the public URLs and the
demo's content back. A 're-record' job carries the edited content and skips the AI writing.
Background music: whatever track is uploaded to the bucket at assets/music.mp3 (none -> silent).
Exits when the queue is empty. The repo is public, so this logs job ids only, never lead details.

Env (GitHub secrets):
  API_BASE_URL            https://eden-dashboard-api.onrender.com
  DEMO_WORKER_SECRET      same value as on Render
  R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
  R2_PUBLIC_URL           public base of the bucket, e.g. https://demos.eden-xi.com
  GROQ_API_KEY and/or GEMINI_API_KEY
"""

import asyncio
import logging
import os
import re
import sys
import tempfile
from pathlib import Path

import httpx

from .services.demo_video_agent import DemoError, generate_demo_and_video

log = logging.getLogger("demo_worker")

JOB_TIMEOUT = 15 * 60  # seconds per video, end to end
MAX_JOBS_PER_RUN = 25  # keeps one Actions run well under its time limit; the next dispatch continues


def _env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise SystemExit(f"Missing environment variable {name}")
    return value


def _account_id() -> str:
    """R2_ACCOUNT_ID may be the bare 32-hex id or a pasted endpoint URL (https://<id>.r2.cloudflarestorage.com/...)."""
    match = re.search(r"[0-9a-fA-F]{32}", _env("R2_ACCOUNT_ID"))
    if not match:
        raise SystemExit("R2_ACCOUNT_ID doesn't contain a 32-character Cloudflare account ID")
    return match.group(0).lower()


class Api:
    def __init__(self, base: str, secret: str):
        # Render's free instance can take ~50s to wake up
        self.client = httpx.AsyncClient(base_url=base.rstrip("/"), headers={"X-Worker-Secret": secret}, timeout=90)

    async def _post(self, path: str, json: dict | None = None) -> httpx.Response:
        for attempt in range(4):
            try:
                resp = await self.client.post(path, json=json)
                if resp.status_code < 500:
                    return resp
            except httpx.HTTPError as exc:
                log.warning("API %s failed (%s), retrying", path, type(exc).__name__)
            await asyncio.sleep(5 * (attempt + 1))
        raise RuntimeError(f"API {path} kept failing")

    async def claim(self) -> dict | None:
        resp = await self._post("/api/demo-worker/claim")
        if resp.status_code == 204:
            return None
        resp.raise_for_status()
        return resp.json()

    async def report(self, job_id: str, **fields) -> None:
        resp = await self._post(f"/api/demo-worker/jobs/{job_id}", json=fields)
        if resp.status_code >= 400:
            log.warning("report for job %s rejected: %s", job_id, resp.status_code)

    async def close(self) -> None:
        await self.client.aclose()


class R2:
    def __init__(self):
        import boto3
        from botocore.config import Config

        self.bucket = _env("R2_BUCKET")
        self.public = _env("R2_PUBLIC_URL").rstrip("/")
        self.s3 = boto3.client(
            "s3",
            endpoint_url=f"https://{_account_id()}.r2.cloudflarestorage.com",
            aws_access_key_id=_env("R2_ACCESS_KEY_ID"),
            aws_secret_access_key=_env("R2_SECRET_ACCESS_KEY"),
            region_name="auto",
            config=Config(request_checksum_calculation="when_required", response_checksum_validation="when_required"),
        )

    def keys(self, slug: str) -> dict[str, str]:
        # the site lives at /d/{slug} (no .html, R2 has no index documents); the rest under it
        return {"demo": f"d/{slug}", "watch": f"d/{slug}/video", "video": f"d/{slug}/demo.mp4", "poster": f"d/{slug}/poster.jpg"}

    def urls(self, slug: str) -> dict[str, str]:
        k = self.keys(slug)
        return {
            "demo_url": f"{self.public}/{k['demo']}",
            "watch_url": f"{self.public}/{k['watch']}",
            "video_url": f"{self.public}/{k['video']}",
            "poster_url": f"{self.public}/{k['poster']}",
        }

    @property
    def music_url(self) -> str:
        return f"{self.public}/assets/music.mp3"

    async def upload(self, path: Path, key: str, content_type: str) -> None:
        # pages change when a rep edits the demo, so they're only cached briefly
        cache = "public, max-age=60"  # re-records and edits overwrite the same keys
        await asyncio.to_thread(
            self.s3.upload_file,
            str(path),
            self.bucket,
            key,
            ExtraArgs={"ContentType": content_type, "CacheControl": cache},
        )


async def process(api: Api, r2: R2, job: dict, root: Path) -> None:
    job_id, slug = job["job_id"], job["slug"]
    urls = r2.urls(slug)

    async def on_status(status: str) -> None:
        log.info("job %s: %s", job_id, status)
        await api.report(job_id, status=status)

    try:
        out = await asyncio.wait_for(
            generate_demo_and_video(
                job_id, job["lead"], slug=slug, public_urls=urls, root=root, on_status=on_status,
                content=job.get("content"), music_url=r2.music_url,
            ),
            timeout=JOB_TIMEOUT,
        )
        keys = r2.keys(slug)
        await r2.upload(out.video, keys["video"], "video/mp4")
        await r2.upload(out.poster, keys["poster"], "image/jpeg")
        await r2.upload(out.site_html, keys["demo"], "text/html; charset=utf-8")
        await r2.upload(out.watch_html, keys["watch"], "text/html; charset=utf-8")
        await api.report(job_id, status="completed", content=out.content, **urls)
        log.info("job %s: completed", job_id)
    except asyncio.TimeoutError:
        await api.report(job_id, status="failed", error="Timed out while making the video. Try again.")
    except DemoError as exc:
        log.warning("job %s failed: %s", job_id, exc)
        await api.report(job_id, status="failed", error=str(exc)[:500])
    except Exception as exc:  # noqa: BLE001 - report anything else and move on to the next job
        log.exception("job %s crashed", job_id)
        await api.report(job_id, status="failed", error=f"Video worker error: {type(exc).__name__}")


async def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    api = Api(_env("API_BASE_URL"), _env("DEMO_WORKER_SECRET"))
    r2 = R2()
    done = 0
    try:
        with tempfile.TemporaryDirectory(prefix="demo-") as tmp:
            while done < MAX_JOBS_PER_RUN:
                job = await api.claim()
                if job is None:
                    break
                await process(api, r2, job, Path(tmp))
                done += 1
    finally:
        await api.close()
    log.info("processed %d job(s)", done)
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
