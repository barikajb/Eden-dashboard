"""Create (or reset) a dashboard login from the command line.

Usage (from backend/, with DATABASE_URL in .env):
    python -m app.create_user --name "Jane Doe" --email jane@eden-xi.com --role admin
The password is prompted for (not echoed). Running it again for the same email
resets that user's password, name and role.
"""

import argparse
import asyncio
import getpass
import os

import asyncpg
from dotenv import load_dotenv

from .auth import hash_password


async def main() -> None:
    parser = argparse.ArgumentParser(description="Create or reset an Eden Dashboard user.")
    parser.add_argument("--name", required=True)
    parser.add_argument("--email", required=True)
    parser.add_argument("--role", choices=["admin", "rep"], default="rep")
    args = parser.parse_args()

    password = getpass.getpass("Password (8-72 characters): ")
    if not 8 <= len(password.encode()) <= 72:
        raise SystemExit("Password must be 8-72 characters.")
    if getpass.getpass("Repeat password: ") != password:
        raise SystemExit("Passwords don't match.")

    load_dotenv()
    conn = await asyncpg.connect(os.environ["DATABASE_URL"], statement_cache_size=0)
    try:
        row = await conn.fetchrow(
            """
            INSERT INTO users (name, email, password_hash, role)
            VALUES ($1, lower($2), $3, $4)
            ON CONFLICT ((lower(email))) DO UPDATE
               SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash,
                   role = EXCLUDED.role, is_active = true
            RETURNING id, (xmax = 0) AS created
            """,
            args.name.strip(),
            args.email.strip(),
            hash_password(password),
            args.role,
        )
    finally:
        await conn.close()
    print(f"{'Created' if row['created'] else 'Updated'} {args.role} {args.email} ({row['id']}).")


if __name__ == "__main__":
    asyncio.run(main())
