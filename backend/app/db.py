import json

import asyncpg

from .config import Settings

_pool: asyncpg.Pool | None = None


async def _init_connection(conn: asyncpg.Connection) -> None:
    # read/write JSON and JSONB columns as Python lists/dicts
    for typename in ("json", "jsonb"):
        await conn.set_type_codec(typename, encoder=json.dumps, decoder=json.loads, schema="pg_catalog")


async def init_pool(settings: Settings) -> asyncpg.Pool:
    global _pool
    _pool = await asyncpg.create_pool(
        settings.database_url,
        min_size=1,
        max_size=5,
        # 0 is required behind Neon's pgbouncer (pooled) endpoint
        statement_cache_size=settings.db_statement_cache_size,
        # drop idle connections before Neon suspends the compute
        max_inactive_connection_lifetime=60,
        init=_init_connection,
    )
    return _pool


def get_pool() -> asyncpg.Pool:
    if _pool is None:
        raise RuntimeError("Database pool is not initialized")
    return _pool


async def close_pool() -> None:
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None
