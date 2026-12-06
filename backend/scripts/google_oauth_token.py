"""One-time helper: get a Google OAuth refresh token for the booking calendar.

Run on your own computer (not on Render):
    pip install google-auth-oauthlib
    python scripts/google_oauth_token.py path/to/client_secret.json

1. In Google Cloud Console: enable the Google Calendar API, configure the OAuth
   consent screen, and create an OAuth client ID of type "Desktop app".
   Download its JSON (client_secret_....json).
2. IMPORTANT: set the consent screen's publishing status to "In production".
   While it's in "Testing", Google expires the refresh token after 7 days.
3. Run this script, sign in with the Google account that owns the calendar,
   and copy the three printed values into backend/.env and Render.
"""

import json
import sys

from google_auth_oauthlib.flow import InstalledAppFlow

SCOPES = [
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/calendar.readonly",
]


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    path = sys.argv[1]
    flow = InstalledAppFlow.from_client_secrets_file(path, SCOPES)
    creds = flow.run_local_server(port=0, prompt="consent", access_type="offline")
    with open(path, encoding="utf-8") as f:
        client = json.load(f).get("installed") or {}
    print("\nAdd these to backend/.env and to Render's environment:\n")
    print(f"GOOGLE_OAUTH_CLIENT_ID={client.get('client_id', creds.client_id)}")
    print(f"GOOGLE_OAUTH_CLIENT_SECRET={client.get('client_secret', creds.client_secret)}")
    print(f"GOOGLE_OAUTH_REFRESH_TOKEN={creds.refresh_token}")


if __name__ == "__main__":
    main()
