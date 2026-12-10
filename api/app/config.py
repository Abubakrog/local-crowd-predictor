import os
from datetime import timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def _load_dotenv(path: Path) -> None:
    """Read KEY=value lines from .env (git-ignored) without overriding real environment variables."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_dotenv(ROOT / ".env")

DB_PATH = Path(os.environ.get("CROWD_DB", ROOT / "db" / "crowd.sqlite3"))
MODEL_PATH = Path(os.environ.get("CROWD_MODEL", ROOT / "ml" / "models" / "crowd_model.joblib"))
HOLIDAYS_PATH = ROOT / "db" / "holidays.json"

# Mumbai time. A fixed offset avoids needing tzdata on Windows.
IST = timezone(timedelta(hours=5, minutes=30), "IST")

# Leave unset to use the in-memory live store; set to e.g. an Upstash URL to use Redis.
REDIS_URL = os.environ.get("REDIS_URL", "")

# Strict mode enforces location and "train is actually at this station now" checks.
# Off by default so the demo works at any hour and from a laptop without GPS.
STRICT_CHECKS = os.environ.get("STRICT_CHECKS", "0") == "1"

LIVE_WINDOW_SEC = 20 * 60          # live reports older than this are ignored
RECENCY_HALF_LIFE_SEC = 10 * 60    # a report 10 minutes old counts half as much
BLEND_K = 3                        # w = n / (n + K)
STATION_RADIUS_KM = 1.5            # reports must come from this close to a station
RATE_SAME_TRAIN_SEC = 3 * 60       # one report per train per user in this window
RATE_PER_HOUR = 12                 # max reports per user per hour
NO_LOCATION_WEIGHT = 0.5           # weight multiplier for reports without a location (lenient mode)
DEFAULT_TRUST = 0.6

CORS_ORIGINS = os.environ.get("CORS_ORIGINS", "*").split(",")
