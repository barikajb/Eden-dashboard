"""30-day smart cache: reuse a recent batch for the same location + industry."""

import asyncpg


async def find_recent_batch(
    conn: asyncpg.Connection, location: str, industry: str, ttl_days: int
) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        SELECT id, location_query, industry, zip_code, total_operational_found, created_at
        FROM search_batches
        WHERE location_key = lower(btrim($1))
          AND industry_key = lower(btrim($2))
          AND created_at >= now() - make_interval(days => $3)
        ORDER BY created_at DESC
        LIMIT 1
        """,
        location,
        industry,
        ttl_days,
    )
