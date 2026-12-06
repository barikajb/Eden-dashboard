from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str
    google_places_api_key: str = ""
    cors_origins: str = "http://localhost:5173"
    app_api_key: str

    cache_ttl_days: int = 30
    places_max_pages: int = 3
    audit_concurrency: int = 3
    playwright_concurrency: int = 1
    audit_http_timeout_seconds: float = 12.0
    # Re-check sites in headless Chromium when the fast fetch finds no chatbot or no
    # online ordering, to catch widgets injected by JavaScript / tag managers. Slower.
    deep_audit: bool = True
    db_statement_cache_size: int = 0

    # brute-force protection for the shared access key
    auth_max_failures_per_ip: int = 5
    auth_max_failures_global: int = 30
    auth_lockout_seconds: int = 900

    # user logins (JWT). If JWT_SECRET is empty a secret is derived from APP_API_KEY,
    # so existing deploys keep working; set your own in production.
    jwt_secret: str = ""
    jwt_ttl_hours: int = 12
    # display name of the built-in admin you become when you sign in with APP_API_KEY
    owner_name: str = "Owner"

    # Google Calendar booking. Use EITHER an OAuth refresh token (personal Gmail)
    # OR a service account (Google Workspace with domain-wide delegation).
    google_oauth_client_id: str = ""
    google_oauth_client_secret: str = ""
    google_oauth_refresh_token: str = ""
    google_service_account_json: str = ""  # the JSON itself, or a path to the file
    google_service_account_subject: str = ""  # Workspace user to impersonate
    google_calendar_id: str = "primary"
    booking_timezone: str = "America/New_York"
    booking_day_start_hour: int = 9
    booking_day_end_hour: int = 17
    booking_slot_minutes: int = 15
    booking_weekdays: str = "0,1,2,3,4"  # Monday=0 ... Sunday=6
    booking_min_notice_minutes: int = 120
    booking_max_days_ahead: int = 60

    @property
    def jwt_signing_key(self) -> str:
        if self.jwt_secret:
            return self.jwt_secret
        import hashlib
        import hmac

        return hmac.new(self.app_api_key.encode(), b"eden-dashboard-jwt", hashlib.sha256).hexdigest()

    @property
    def booking_weekday_set(self) -> set[int]:
        return {int(d) for d in self.booking_weekdays.split(",") if d.strip().isdigit()}

    @property
    def calendar_configured(self) -> bool:
        oauth = all((self.google_oauth_client_id, self.google_oauth_client_secret, self.google_oauth_refresh_token))
        return oauth or bool(self.google_service_account_json)

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
