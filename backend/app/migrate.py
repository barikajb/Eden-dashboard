"""Apply SQL migrations in backend/migrations/ in filename order.

Usage (from backend/):  python -m app.migrate
Each file runs once inside a transaction and is recorded in schema_migrations.
"""

import asyncio
import os
from pathlib import Path

import asyncpg
from dotenv import load_dotenv

MIGRATIONS_DIR = Path(__file__).resolve().parent.parent / "migrations"


async def migrate() -> None:
    load_dotenv()
    database_url = os.environ["DATABASE_URL"]
    conn = await asyncpg.connect(database_url, statement_cache_size=0)
    try:
        await conn.execute(
            """
            CREATE TABLE IF NOT EXISTS schema_migrations (
                filename   TEXT PRIMARY KEY,
                applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
            )
            """
        )
        applied = {r["filename"] for r in await conn.fetch("SELECT filename FROM schema_migrations")}

        files = sorted(p for p in MIGRATIONS_DIR.glob("*.sql"))
        pending = [p for p in files if p.name not in applied]
        if not pending:
            print("Database is up to date.")
            return

        for path in pending:
            print(f"Applying {path.name} ...")
            async with conn.transaction():
                await conn.execute(path.read_text(encoding="utf-8"))
                await conn.execute("INSERT INTO schema_migrations (filename) VALUES ($1)", path.name)
        print(f"Applied {len(pending)} migration(s).")
    finally:
        await conn.close()


if __name__ == "__main__":
    asyncio.run(migrate())
