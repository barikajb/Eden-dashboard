# Eden Dashboard

**Find local businesses with outdated websites, see what each one is missing, and manage the sale from first call to commission.**

Finding web design clients usually means searching Google Maps, checking websites one at a time, and tracking calls in a spreadsheet. Eden Dashboard brings that work into one app. I built it for my own project, Eden Suite.

<!-- SCREENSHOT: Find Leads page, using sample data -->

## What it does

- **Finds leads:** searches Google Places by location and industry, filters out national chains, and reuses recent searches to save API credits
- **Audits websites:** checks for HTTPS, mobile support, chatbots, online ordering, and features that matter for each industry
- **Suggests what to pitch:** an AI model reviews each site and recommends services that fit the business
- **Builds demos:** generates a sample website and records a walkthrough video of it
- **Handles outreach:** sends Gmail templates, syncs replies, and supports unsubscribes
- **Tracks sales:** includes a Kanban pipeline, call logs, Cal.com bookings, and commission reports

<!-- SCREENSHOTS: website audit, pipeline -->

## How it works

```mermaid
flowchart LR
    UI[React dashboard] --> API[FastAPI backend]
    API --> DB[(PostgreSQL)]
    API --> Places[Google Places]
    API --> Audit[Website auditor]
    Audit --> AI[Groq, with Gemini as backup]
    API --> Gmail[Gmail]
    Cal[Cal.com] -->|signed webhook| API
    API -->|starts| Worker[GitHub Actions video worker]
    Worker --> R2[Cloudflare R2]
```

## Built with

| Area | Tools |
| --- | --- |
| Frontend | React, Vite, Tailwind CSS, TanStack Query |
| Backend | Python, FastAPI, asyncpg, httpx |
| Database | PostgreSQL on Neon |
| Auditing and video | Playwright, FFmpeg |
| AI | Groq, Gemini |
| Hosting | Render, Cloudflare, GitHub Actions |

## Engineering highlights

- **Designed for a 512 MB server:** audits try a fast HTTP request first and use a headless browser only when needed. Video recording runs separately on GitHub Actions.
- **Audits survive restarts:** the queue is stored in PostgreSQL, so interrupted work resumes when the server starts again.
- **Access control:** admin and sales rep roles, sign-in lockouts, signed webhooks, and encrypted Gmail tokens.
- **Consistent commissions:** PostgreSQL calculates the splits, so they always match the amount collected.

## Run it locally

You'll need Python, Node.js, a PostgreSQL database, and a Google Places API key.

See the **[setup and deployment guide](docs/SETUP.md)** for full instructions.

## License

Copyright (c) 2026 barikajb. All rights reserved. The code is public for viewing only. See [LICENSE](LICENSE).
