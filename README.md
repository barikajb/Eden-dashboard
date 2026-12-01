# Eden Dashboard

Lead-generation and website-auditing dashboard for finding local businesses that need
websites, AI chatbots, or online ordering.

- **Frontend:** React + Vite + Tailwind CSS (Cloudflare Pages)
- **Backend:** FastAPI + httpx + Playwright (Render)
- **Database:** PostgreSQL on Neon

## Database setup

1. Create a free Neon project and copy the **pooled** connection string.
2. `cd backend`, copy `.env.example` to `.env`, and fill in `DATABASE_URL`.
3. Install dependencies and run migrations:

   ```bash
   python -m venv .venv
   .venv\Scripts\activate        # Windows
   pip install -r requirements.txt
   python -m app.migrate
   ```

_Backend, frontend, and deployment instructions will be added as those parts are built._

## License

Copyright (c) 2026 barikajb. All rights reserved. See [LICENSE](LICENSE).
