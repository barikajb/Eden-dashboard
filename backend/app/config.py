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

    # Cal.com webhook signing secret (Cal.com -> Settings -> Developer -> Webhooks)
    cal_webhook_secret: str = ""

    # Gmail outreach (Google Cloud OAuth client, "Web application" type)
    google_client_id: str = ""
    google_client_secret: str = ""
    gmail_redirect_uri: str = ""  # https://<api host>/api/auth/gmail/callback
    # where the browser lands after connecting Gmail; defaults to the first CORS origin
    frontend_url: str = ""
    # CAN-SPAM: physical mailing address printed in every outreach email footer.
    # Sending is refused until it is set.
    mailing_address: str = ""
    # public base URL of this API, used for unsubscribe links (derived from GMAIL_REDIRECT_URI if empty)
    public_api_url: str = ""
    # demo page linked from templates as {{demo_link}}
    demo_base_url: str = "https://eden-xi.com/demo"

    # AI website analyzer: Groq first, Gemini as fallback (either one is enough)
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-120b"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"

    # demo site + walkthrough videos, made by a GitHub Actions worker (.github/workflows/demo-video.yml).
    # GITHUB_TOKEN: fine-grained token for the repo with "Actions: read and write".
    github_token: str = ""
    github_repo: str = "barikajb/Eden-dashboard"
    demo_workflow: str = "demo-video.yml"
    demo_workflow_ref: str = "main"
    # shared secret the worker sends back (X-Worker-Secret); same value as the GitHub secret
    demo_worker_secret: str = ""
    # Cloudflare R2 (demo files): the API publishes edited demo pages itself
    r2_account_id: str = ""
    r2_access_key_id: str = ""
    r2_secret_access_key: str = ""
    r2_bucket: str = "eden-demos"
    r2_public_url: str = "https://demos.eden-xi.com"
    # Claude edits demos from a plain-English request ("make it navy, add a gluten-free tab")
    anthropic_api_key: str = ""
    claude_model: str = "claude-opus-5-5"

    @property
    def jwt_signing_key(self) -> str:
        if self.jwt_secret:
            return self.jwt_secret
        import hashlib
        import hmac

        return hmac.new(self.app_api_key.encode(), b"eden-dashboard-jwt", hashlib.sha256).hexdigest()

    @property
    def frontend_base(self) -> str:
        return (self.frontend_url or (self.cors_origin_list or ["http://localhost:5173"])[0]).rstrip("/")

    @property
    def api_base(self) -> str:
        if self.public_api_url:
            return self.public_api_url.rstrip("/")
        marker = "/api/auth/gmail/callback"
        if self.gmail_redirect_uri.endswith(marker):
            return self.gmail_redirect_uri[: -len(marker)]
        return ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
