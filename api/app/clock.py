import json
from datetime import date, datetime

from .config import HOLIDAYS_PATH, IST


def now_ist() -> datetime:
    return datetime.now(IST)


FIXED_HOLIDAYS = {"01-26", "05-01", "08-15", "10-02", "12-25"}


def _listed_holidays() -> set[str]:
    try:
        return set(json.loads(HOLIDAYS_PATH.read_text(encoding="utf-8"))["dates"])
    except (OSError, ValueError, KeyError):
        return set()


HOLIDAYS = _listed_holidays()


def is_holiday(d: date) -> bool:
    return d.strftime("%m-%d") in FIXED_HOLIDAYS or d.isoformat() in HOLIDAYS


def day_type(d: date) -> str:
    if is_holiday(d):
        return "holiday"
    return "weekend" if d.weekday() >= 5 else "weekday"


def parse_hhmm(value: str | None, default: int) -> int:
    if not value:
        return default
    try:
        h, m = value.strip().split(":")[:2]
        return int(h) * 60 + int(m)
    except ValueError:
        return default


def fmt_min(minute: int) -> str:
    minute %= 1440
    return f"{minute // 60:02d}:{minute % 60:02d}"


def fmt_12h(minute: int) -> str:
    minute %= 1440
    h, m = divmod(minute, 60)
    return f"{(h % 12) or 12}:{m:02d}"
