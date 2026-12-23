from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", env_ignore_empty=True)

    app_env: str = "production"
    public_url: str = "http://localhost:8080"
    clinic_timezone: str = "Asia/Dhaka"
    policy_version: str = "2026-12"

    database_url: str
    redis_url: str = "redis://redis:6379/0"
    data_encryption_key: str  # base64, 32 bytes

    supabase_url: str                    # as the browser sees it
    supabase_internal_url: str = ""      # as the API sees it (self-hosted only)
    supabase_publishable_key: str
    supabase_secret_key: str
    supabase_jwt_secret: str = ""        # only for legacy HS256 / self-hosted
    staff_mfa_required: bool = False

    ai_provider: str = "none"            # none | anthropic | openai | ollama
    anthropic_api_key: str = ""
    anthropic_model: str = "claude-opus-5-6"
    openai_api_key: str = ""
    openai_model: str = ""
    ollama_url: str = "http://host.docker.internal:11434"
    ollama_model: str = "llama3.2"
    embedding_provider: str = "none"     # none | openai | ollama
    openai_embedding_model: str = "text-embedding-3-small"
    ollama_embedding_model: str = "nomic-embed-text"

    n8n_webhook_url: str = ""
    n8n_shared_secret: str = ""
    sms_enabled: bool = False

    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""

    @property
    def auth_base(self) -> str:
        return (self.supabase_internal_url or f"{self.supabase_url.rstrip('/')}/auth/v1").rstrip("/")


@lru_cache
def settings() -> Settings:
    return Settings()
