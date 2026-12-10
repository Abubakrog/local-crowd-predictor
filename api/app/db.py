import sqlite3
import threading
from contextlib import contextmanager

from .config import DB_PATH, ROOT

_local = threading.local()


def connect(path=None) -> sqlite3.Connection:
    conn = sqlite3.connect(str(path or DB_PATH), check_same_thread=False, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")
    return conn


def get_conn() -> sqlite3.Connection:
    """One connection per thread."""
    conn = getattr(_local, "conn", None)
    if conn is None:
        conn = connect()
        _local.conn = conn
    return conn


@contextmanager
def transaction():
    conn = get_conn()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise


def apply_schema(conn: sqlite3.Connection) -> None:
    conn.executescript((ROOT / "db" / "schema.sql").read_text(encoding="utf-8"))
    conn.commit()
