import logging
from contextlib import asynccontextmanager

import httpx
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .auth import get_current_user
from .config import get_settings
from .db import close_pool, init_pool
from .routers import auth, batches, businesses, calendar, call_logs, commissions, deals
from .services.auditor import AuditWorker

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    await init_pool(settings)
    app.state.http = httpx.AsyncClient(
        limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
    )
    # The worker resumes any audits left 'pending' (e.g. after a Render spin-down).
    app.state.auditor = AuditWorker(settings, app.state.http)
    app.state.auditor.start()
    try:
        yield
    finally:
        await app.state.auditor.stop()
        await app.state.http.aclose()
        await close_pool()


app = FastAPI(title="Eden Dashboard API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origin_list,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Content-Type", "X-API-Key", "Authorization"],
)


@app.get("/health")
async def health():
    return {"ok": True}


# login and the public booking routes handle their own auth / rate limits
app.include_router(auth.router)
app.include_router(calendar.router)

signed_in = [Depends(get_current_user)]
app.include_router(batches.router, dependencies=signed_in)
app.include_router(businesses.router, dependencies=signed_in)
app.include_router(deals.router)
app.include_router(call_logs.router)
app.include_router(commissions.router)
