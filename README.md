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

## Run the backend locally

```bash
cd backend
.venv\Scripts\activate
python -m playwright install chromium   # one-time
uvicorn app.main:app --reload
```

All `/api/*` routes require the header `X-API-Key: <APP_API_KEY>`. Five wrong keys from one IP
(or 30 overall) within 15 minutes lock out further attempts for 15 minutes.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/batches/pull` | `{location, industry, force_refresh}`: returns a cached batch (0 API calls) or pulls from Google Places |
| GET | `/api/batches` | Saved searches, newest first |
| GET | `/api/batches/{id}/progress` | Audit progress counts for a batch |
| GET | `/api/businesses` | Lead explorer with filters |
| GET | `/api/businesses/facets` | Distinct zip codes and industries |
| PATCH | `/api/businesses/{place_id}` | Update `call_status` / `caller_notes` |

## Deploy the backend (Render)

The repo includes `render.yaml` (Docker, free plan). Create a Blueprint from this repo on Render,
then set `DATABASE_URL`, `GOOGLE_PLACES_API_KEY`, `APP_API_KEY`, and `CORS_ORIGINS` in the dashboard.
Migrations run automatically on each start.

## Run the frontend locally

```bash
cd frontend
copy .env.example .env      # set VITE_API_BASE_URL if the API isn't on localhost:8000
npm install
npm run dev
```

Open http://localhost:5173 and enter your access key (the `APP_API_KEY` value). The key is stored
only in your browser, never in the code or the build.

## Deploy the frontend (Cloudflare)

Connect this repo in Cloudflare **Workers & Pages** with:

- **Root directory:** `frontend`
- **Build command:** `npm run build`
- **Deploy command (Workers):** `npx wrangler deploy` (uses `frontend/wrangler.jsonc`)
  or **Output directory (Pages):** `dist`
- **Build variables:** `VITE_API_BASE_URL=https://<your-render-service>.onrender.com`, `NODE_VERSION=22`

Then add the site URL (e.g. `https://eden-dashboard.<account>.workers.dev`) to `CORS_ORIGINS` on Render.

## License

Copyright (c) 2026 barikajb. All rights reserved. See [LICENSE](LICENSE).
