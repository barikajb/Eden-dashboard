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

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
