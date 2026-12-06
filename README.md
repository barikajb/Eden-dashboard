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

## CRM: logins, pipeline, commissions, booking

The dashboard is also a small CRM with a sidebar for **Lead Finder**, **Pipeline** (a Kanban board),
**Commissions**, **Public Booking Link** and **Team** (admins only). Migration `003_crm.sql` adds the
`users`, `deals` and `call_logs` tables. Render applies it automatically on deploy; to apply it locally,
run `python -m app.migrate`.

### Signing in
- **Access key:** the existing `APP_API_KEY` still works. It signs you in as the built-in *Owner* admin,
  and the old `X-API-Key` header is still accepted.
- **Email + password:** create the first admin from `backend/` with
  `python -m app.create_user --name "Your Name" --email you@eden-xi.com --role admin`
  (it prompts for the password). After that, add reps from the **Team** page.
- **Admins** see everything. **Reps** see only their own deals, call logs and commissions,
  and can't pull new businesses (pulls spend Places API credits).
- Set `JWT_SECRET` on Render to a long random value. `render.yaml` generates one for new blueprints.

### Deals and commissions
`rep_commission` (25%), `engineering_split` (45%) and `business_split` (30%) are Postgres generated
columns on `amount_collected`. They recalculate on every update and always add up to the amount collected.
Logging a *Demo Sent* or *Meeting Booked* call moves the open deal forward. *No Answer*,
*Meeting Booked* and *Not Interested* also update the lead's Call Status in Lead Finder.

### Google Calendar booking (`/book`)
The public page at `https://<dashboard>/book` shows open 15-minute slots, Mon–Fri 9:00–5:00 ET. Each booking
creates an event with a Google Meet link and emails the invite to the prospect. To connect a personal Gmail calendar:

1. In Google Cloud Console, enable the **Google Calendar API** and set up the **OAuth consent screen**.
   Set its publishing status to **In production**: in *Testing* mode, refresh tokens expire after 7 days.
2. Create an **OAuth client ID** of type *Desktop app* and download its JSON.
3. On your computer: `pip install google-auth-oauthlib`, then
   `python backend/scripts/google_oauth_token.py path/to/client_secret.json`. Sign in with the calendar's Google account.
4. Put the printed `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` and `GOOGLE_OAUTH_REFRESH_TOKEN`
   into Render's environment (and `backend/.env` for local use).

A service account (`GOOGLE_SERVICE_ACCOUNT_JSON`) is also supported, but it can only create Meet links on
Google Workspace with domain-wide delegation (`GOOGLE_SERVICE_ACCOUNT_SUBJECT`). Hours, time zone and notice
period are set with the `BOOKING_*` variables in `backend/.env.example`. The public endpoints are rate-limited
per IP, and every booking is re-checked against free/busy before it's created.

### Logo
`frontend/public/logo.svg` (the sidebar and booking page) and `frontend/public/favicon.svg` hold the Eden.xi Ξ leaf.
To change the logo, replace those files.

## License

Copyright (c) 2026 barikajb. All rights reserved. See [LICENSE](LICENSE).
