from pathlib import Path

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")
    dart_api_key: SecretStr = SecretStr("")
    database_url: str = f"sqlite:///{(ROOT / 'data/stock.db').as_posix()}"
    data_dir: Path = ROOT / "data"
    poll_seconds: int = Field(default=300, ge=60)
    backfill_start_year: int = Field(default=2015, ge=2015)
    dart_daily_budget: int = Field(default=18000, ge=1)
    dart_request_interval: float = Field(default=0.6, ge=0.1)
    api_host: str = "127.0.0.1"
    api_port: int = 8000


settings = Settings()
if not settings.data_dir.is_absolute():
    settings.data_dir = ROOT / settings.data_dir
