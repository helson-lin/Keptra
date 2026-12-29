"""SQLite persistence layer for Keptra."""
from __future__ import annotations

from contextlib import contextmanager
import sqlite3
import threading
from datetime import datetime, timezone
from typing import Any, Iterable, Iterator

from .config import DB_PATH

_local = threading.local()
_write_lock = threading.Lock()

SCHEMA_VERSION = 3

SCHEMA = """
CREATE TABLE IF NOT EXISTS posts (
    id               TEXT PRIMARY KEY,
    url              TEXT,
    author_name      TEXT,
    author_handle    TEXT,
    author_avatar    TEXT,
    author_verified  INTEGER DEFAULT 0,
    text             TEXT DEFAULT '',
    lang             TEXT,
    created_at       TEXT,
    favorite_count   INTEGER DEFAULT 0,
    reply_count      INTEGER DEFAULT 0,
    media_kind       TEXT DEFAULT 'text',
    duration         REAL,
    width            INTEGER,
    height           INTEGER,
    poster_path      TEXT,
    note             TEXT DEFAULT '',
    status           TEXT DEFAULT 'ready',
    error            TEXT,
    source           TEXT,
    tagged_at        TEXT,
    added_at         TEXT
);
CREATE INDEX IF NOT EXISTS idx_posts_status_created ON posts(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_status_added ON posts(status, added_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_author ON posts(author_handle);
CREATE INDEX IF NOT EXISTS idx_posts_media_kind ON posts(media_kind);

CREATE TABLE IF NOT EXISTS media (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id   TEXT NOT NULL,
    kind      TEXT NOT NULL,
    path      TEXT NOT NULL,
    mime      TEXT,
    width     INTEGER,
    height    INTEGER,
    duration  REAL,
    filesize  INTEGER,
    position  INTEGER DEFAULT 0,
    swatches  TEXT
);
CREATE INDEX IF NOT EXISTS idx_media_post ON media(post_id);
CREATE INDEX IF NOT EXISTS idx_media_kind_post ON media(kind, post_id);

CREATE TABLE IF NOT EXISTS tags (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT UNIQUE NOT NULL,
    color      TEXT DEFAULT '#6b7280',
    kind       TEXT DEFAULT 'auto',
    created_at TEXT
);

CREATE TABLE IF NOT EXISTS post_tags (
    post_id TEXT NOT NULL,
    tag_id  INTEGER NOT NULL,
    source  TEXT DEFAULT 'auto',
    score   REAL DEFAULT 0,
    PRIMARY KEY (post_id, tag_id)
);
CREATE INDEX IF NOT EXISTS idx_post_tags_tag ON post_tags(tag_id);

CREATE TABLE IF NOT EXISTS jobs (
    id          TEXT PRIMARY KEY,
    url         TEXT,
    post_id     TEXT,
    status      TEXT DEFAULT 'queued',
    stage       TEXT,
    progress    REAL DEFAULT 0,
    message     TEXT,
    error       TEXT,
    auto_tag    INTEGER,
    created_at  TEXT,
    started_at  TEXT,
    finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
CREATE INDEX IF NOT EXISTS idx_jobs_created ON jobs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_post_status ON jobs(post_id, status);
"""

FTS_SCHEMA = """
CREATE VIRTUAL TABLE IF NOT EXISTS posts_fts USING fts5(
    id,
    text,
    author_handle,
    author_name,
    content='posts',
    content_rowid='rowid',
    tokenize='trigram'
);

CREATE TRIGGER IF NOT EXISTS posts_fts_ai AFTER INSERT ON posts BEGIN
    INSERT INTO posts_fts(rowid, id, text, author_handle, author_name)
    VALUES (
        new.rowid,
        COALESCE(new.id, ''),
        COALESCE(new.text, ''),
        COALESCE(new.author_handle, ''),
        COALESCE(new.author_name, '')
    );
END;

CREATE TRIGGER IF NOT EXISTS posts_fts_ad AFTER DELETE ON posts BEGIN
    INSERT INTO posts_fts(posts_fts, rowid, id, text, author_handle, author_name)
    VALUES (
        'delete',
        old.rowid,
        COALESCE(old.id, ''),
        COALESCE(old.text, ''),
        COALESCE(old.author_handle, ''),
        COALESCE(old.author_name, '')
    );
END;

CREATE TRIGGER IF NOT EXISTS posts_fts_au AFTER UPDATE OF id, text, author_handle, author_name ON posts BEGIN
    INSERT INTO posts_fts(posts_fts, rowid, id, text, author_handle, author_name)
    VALUES (
        'delete',
        old.rowid,
        COALESCE(old.id, ''),
        COALESCE(old.text, ''),
        COALESCE(old.author_handle, ''),
        COALESCE(old.author_name, '')
    );
    INSERT INTO posts_fts(rowid, id, text, author_handle, author_name)
    VALUES (
        new.rowid,
        COALESCE(new.id, ''),
        COALESCE(new.text, ''),
        COALESCE(new.author_handle, ''),
        COALESCE(new.author_name, '')
    );
END;
"""

TAG_COLORS = [
    "#3b82f6", "#8b5cf6", "#ec4899", "#f97316", "#eab308",
    "#22c55e", "#14b8a6", "#06b6d4", "#f43f5e", "#a3e635",
]


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def get_conn() -> sqlite3.Connection:
    conn = getattr(_local, "conn", None)
    if conn is None:
        conn = sqlite3.connect(DB_PATH, timeout=30, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA synchronous=NORMAL")
        conn.execute("PRAGMA busy_timeout=30000")
        conn.execute("PRAGMA foreign_keys=ON")
        _local.conn = conn
    return conn


@contextmanager
def transaction() -> Iterator[sqlite3.Connection]:
    """Run multiple write statements in a single atomic transaction."""
    with _write_lock:
        conn = get_conn()
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise


def _has_column(conn: sqlite3.Connection, table: str, column: str) -> bool:
    cols = conn.execute(f"PRAGMA table_info({table})").fetchall()
    return any(row["name"] == column for row in cols)


def _has_fts(conn: sqlite3.Connection) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='posts_fts'"
    ).fetchone()
    return row is not None


def _run_migrations(conn: sqlite3.Connection) -> None:
    version = int(conn.execute("PRAGMA user_version").fetchone()[0])

    # Migration 1: persist auto_tag preference on jobs for crash recovery.
    if not _has_column(conn, "jobs", "auto_tag"):
        conn.execute("ALTER TABLE jobs ADD COLUMN auto_tag INTEGER")

    # Migration 2: SQLite FTS5 trigram index for fast Latin + CJK substring search.
    if version < 2 or not _has_fts(conn):
        try:
            conn.executescript(FTS_SCHEMA)
            conn.execute("INSERT INTO posts_fts(posts_fts) VALUES('rebuild')")
        except sqlite3.OperationalError:
            # Older SQLite builds without FTS5/trigram cleanly fall back to LIKE.
            pass

    # Migration 3: persist per-media dominant color swatches (JSON array of HEX codes).
    if not _has_column(conn, "media", "swatches"):
        conn.execute("ALTER TABLE media ADD COLUMN swatches TEXT")

    if version < SCHEMA_VERSION:
        conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")


def init_db() -> None:
    with _write_lock:
        conn = get_conn()
        conn.executescript(SCHEMA)
        _run_migrations(conn)
        conn.commit()


def query(sql: str, params: Iterable[Any] = ()) -> list[sqlite3.Row]:
    return list(get_conn().execute(sql, tuple(params)).fetchall())


def query_one(sql: str, params: Iterable[Any] = ()) -> sqlite3.Row | None:
    return get_conn().execute(sql, tuple(params)).fetchone()


def execute(sql: str, params: Iterable[Any] = ()) -> sqlite3.Cursor:
    with _write_lock:
        conn = get_conn()
        cur = conn.execute(sql, tuple(params))
        conn.commit()
        return cur


def execute_named(sql: str, params: dict) -> sqlite3.Cursor:
    """For SQL that uses :named placeholders."""
    with _write_lock:
        conn = get_conn()
        cur = conn.execute(sql, params)
        conn.commit()
        return cur


# ---------------------------------------------------------------- posts

def upsert_post(post: dict) -> None:
    cols = [
        "id", "url", "author_name", "author_handle", "author_avatar",
        "author_verified", "text", "lang", "created_at", "favorite_count",
        "reply_count", "media_kind", "duration", "width", "height",
        "poster_path", "note", "status", "error", "source", "tagged_at",
        "added_at",
    ]
    values = {c: post.get(c) for c in cols}
    values["added_at"] = values["added_at"] or now()
    placeholders = ", ".join(f":{c}" for c in cols)
    updates = ", ".join(f"{c}=excluded.{c}" for c in cols if c != "id")
    execute_named(
        f"INSERT INTO posts ({', '.join(cols)}) VALUES ({placeholders}) "
        f"ON CONFLICT(id) DO UPDATE SET {updates}",
        values,
    )


def replace_media(post_id: str, items: list[dict]) -> None:
    from .palette import serialize_swatches

    with transaction() as conn:
        conn.execute("DELETE FROM media WHERE post_id=?", (post_id,))
        for pos, item in enumerate(items):
            swatches_json = serialize_swatches(item.get("swatches"))
            conn.execute(
                "INSERT INTO media (post_id, kind, path, mime, width, height,"
                " duration, filesize, position, swatches) VALUES (?,?,?,?,?,?,?,?,?,?)",
                (
                    post_id, item.get("kind"), item.get("path"), item.get("mime"),
                    item.get("width"), item.get("height"), item.get("duration"),
                    item.get("filesize"), item.get("position", pos), swatches_json,
                ),
            )


def get_post(post_id: str) -> sqlite3.Row | None:
    return query_one("SELECT * FROM posts WHERE id=?", (post_id,))


def get_media(post_id: str) -> list[sqlite3.Row]:
    return query("SELECT * FROM media WHERE post_id=? ORDER BY position, id", (post_id,))


def get_media_by_id(media_id: int) -> sqlite3.Row | None:
    return query_one(
        """
        SELECT m.*, p.poster_path, p.status AS post_status
        FROM media m
        JOIN posts p ON p.id = m.post_id
        WHERE m.id = ?
        """,
        (media_id,),
    )


def update_media_swatches(media_id: int, swatches: list[str] | str | None) -> None:
    from .palette import serialize_swatches

    swatches_json = serialize_swatches(swatches)
    execute("UPDATE media SET swatches=? WHERE id=?", (swatches_json, media_id))


def list_media_for_palette_backfill(
    *, limit: int = 200, force: bool = False, before_id: int | None = None
) -> list[sqlite3.Row]:
    where = ["p.status = 'ready'"]
    params: list[Any] = []
    if not force:
        where.append("m.swatches IS NULL")
    if before_id is not None:
        where.append("m.id < ?")
        params.append(before_id)
    params.append(limit)
    return query(
        f"""
        SELECT m.id, m.post_id, m.kind, m.path, p.poster_path
        FROM media m
        JOIN posts p ON p.id = m.post_id
        WHERE {' AND '.join(where)}
        ORDER BY m.id DESC
        LIMIT ?
        """,
        params,
    )


def delete_post_records(post_id: str) -> None:
    """Atomically remove post_tags, media and post rows in one transaction."""
    with transaction() as conn:
        conn.execute("DELETE FROM post_tags WHERE post_id=?", (post_id,))
        conn.execute("DELETE FROM media WHERE post_id=?", (post_id,))
        conn.execute("DELETE FROM posts WHERE id=?", (post_id,))


def query_posts_rows(
    *,
    tag: str | None = None,
    q: str | None = None,
    kind: str | None = None,
    author: str | None = None,
    color: str | None = None,
    color_threshold: float = 95.0,
    sort: str = "new",
    limit: int = 60,
    offset: int = 0,
    only_ready: bool = False,
) -> tuple[int, list[sqlite3.Row], dict[str, list[str]], dict[str, list[sqlite3.Row]]]:
    """Query filtered/sorted posts with batch-loaded tags and media."""
    from .palette import min_color_distance, normalize_hex_color, parse_swatches

    conn = get_conn()
    where: list[str] = []
    params: list[Any] = []
    if only_ready:
        where.append("p.status = 'ready'")
    if tag == "__untagged__":
        where.append("p.id NOT IN (SELECT post_id FROM post_tags)")
    elif tag:
        where.append(
            "p.id IN (SELECT pt.post_id FROM post_tags pt JOIN tags t ON t.id=pt.tag_id"
            " WHERE t.name=?)"
        )
        params.append(tag)
    if q:
        q_stripped = q.strip()
        if q_stripped:
            use_fts = len(q_stripped) >= 3 and _has_fts(conn)
            if use_fts:
                fts_expr = '"' + q_stripped.replace('"', '""') + '"'
                where.append("p.rowid IN (SELECT rowid FROM posts_fts WHERE posts_fts MATCH ?)")
                params.append(fts_expr)
            else:
                where.append(
                    "(LOWER(p.text) LIKE ? OR LOWER(p.author_handle) LIKE ?"
                    " OR LOWER(p.author_name) LIKE ? OR p.id LIKE ?)"
                )
                needle = f"%{q_stripped.lower()}%"
                params += [needle, needle, needle, f"%{q_stripped}%"]
    if kind:
        where.append("p.media_kind = ?")
        params.append(kind)
    if author:
        where.append("p.author_handle = ?")
        params.append(author)

    norm_color = normalize_hex_color(color)
    clause = f" WHERE {' AND '.join(where)}" if where else ""
    order = {
        "new": "COALESCE(p.created_at, p.added_at) DESC",
        "old": "COALESCE(p.created_at, p.added_at) ASC",
        "added": "p.added_at DESC",
        "size": "total_size DESC",
        "duration": "p.duration DESC NULLS LAST",
        "color": "COALESCE(p.created_at, p.added_at) DESC",
    }[sort]

    if norm_color is not None:
        if sort == "size":
            cand_rows = query(
                f"""
                SELECT p.*, COALESCE((SELECT SUM(m.filesize) FROM media m
                                      WHERE m.post_id = p.id), 0) AS total_size
                FROM posts p{clause}
                ORDER BY {order}
                """,
                params,
            )
        else:
            cand_rows = query(
                f"SELECT p.* FROM posts p{clause} ORDER BY {order}",
                params,
            )

        cand_ids = [r["id"] for r in cand_rows]
        all_media_map: dict[str, list[sqlite3.Row]] = {i: [] for i in cand_ids}
        if cand_ids:
            # SQLite parameter limit safety: chunk IN queries by 500 IDs.
            for start in range(0, len(cand_ids), 500):
                chunk = cand_ids[start : start + 500]
                placeholders = ",".join("?" * len(chunk))
                for r in query(
                    f"SELECT * FROM media WHERE post_id IN ({placeholders}) ORDER BY position, id",
                    chunk,
                ):
                    all_media_map[r["post_id"]].append(r)

        matched: list[tuple[float, sqlite3.Row]] = []
        for row in cand_rows:
            best_dist: float | None = None
            for m in all_media_map[row["id"]]:
                sw = parse_swatches(m["swatches"])
                dist = min_color_distance(norm_color, sw, threshold=color_threshold)
                if dist is not None and (best_dist is None or dist < best_dist):
                    best_dist = dist
            if best_dist is not None:
                matched.append((best_dist, row))

        if sort == "color":
            # Python's Timsort is stable: equal color distance preserves SQL tie-break order.
            matched.sort(key=lambda item: item[0])

        total = len(matched)
        page_rows = [row for _, row in matched[offset : offset + limit]]
        ids = [r["id"] for r in page_rows]
        tag_map: dict[str, list[str]] = {i: [] for i in ids}
        media_map: dict[str, list[sqlite3.Row]] = {i: all_media_map[i] for i in ids}
        if ids:
            placeholders = ",".join("?" * len(ids))
            for r in query(
                f"SELECT pt.post_id, t.name FROM post_tags pt JOIN tags t ON t.id=pt.tag_id"
                f" WHERE pt.post_id IN ({placeholders}) ORDER BY pt.score DESC, t.name",
                ids,
            ):
                tag_map[r["post_id"]].append(r["name"])
        return total, page_rows, tag_map, media_map

    total = int(query_one(f"SELECT COUNT(*) c FROM posts p{clause}", params)["c"])
    if sort == "size":
        rows = query(
            f"""
            SELECT p.*, COALESCE((SELECT SUM(m.filesize) FROM media m
                                  WHERE m.post_id = p.id), 0) AS total_size
            FROM posts p{clause}
            ORDER BY {order}
            LIMIT ? OFFSET ?
            """,
            (*params, limit, offset),
        )
    else:
        rows = query(
            f"SELECT p.* FROM posts p{clause} ORDER BY {order} LIMIT ? OFFSET ?",
            (*params, limit, offset),
        )

    ids = [r["id"] for r in rows]
    tag_map = {i: [] for i in ids}
    media_map = {i: [] for i in ids}
    if ids:
        placeholders = ",".join("?" * len(ids))
        for r in query(
            f"SELECT pt.post_id, t.name FROM post_tags pt JOIN tags t ON t.id=pt.tag_id"
            f" WHERE pt.post_id IN ({placeholders}) ORDER BY pt.score DESC, t.name",
            ids,
        ):
            tag_map[r["post_id"]].append(r["name"])
        for r in query(
            f"SELECT * FROM media WHERE post_id IN ({placeholders}) ORDER BY position, id",
            ids,
        ):
            media_map[r["post_id"]].append(r)

    return total, rows, tag_map, media_map


def list_authors(limit: int = 40) -> list[dict]:
    rows = query(
        """
        SELECT author_handle, author_name, author_avatar, COUNT(*) AS count
        FROM posts WHERE author_handle IS NOT NULL
        GROUP BY author_handle ORDER BY count DESC LIMIT ?
        """,
        (limit,),
    )
    return [dict(r) for r in rows]


def get_stats_summary() -> dict[str, Any]:
    post_stats = query_one(
        """
        SELECT
            COUNT(*) AS posts,
            COALESCE(SUM(CASE WHEN status='ready' THEN 1 ELSE 0 END), 0) AS ready,
            COALESCE(SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END), 0) AS failed,
            MAX(added_at) AS last_added
        FROM posts
        """
    )
    media_stats = query_one(
        """
        SELECT
            COALESCE(SUM(filesize), 0) AS size,
            COUNT(DISTINCT CASE WHEN kind='video' THEN post_id END) AS videos,
            COALESCE(SUM(CASE WHEN kind='image' THEN 1 ELSE 0 END), 0) AS images
        FROM media
        """
    )
    queued = query_one(
        "SELECT COUNT(*) c FROM jobs WHERE status IN ('queued','running')"
    )["c"]
    tag_count = query_one("SELECT COUNT(*) c FROM tags")["c"]
    return {
        "posts": post_stats["posts"],
        "ready": post_stats["ready"],
        "failed": post_stats["failed"],
        "videos": media_stats["videos"],
        "images": media_stats["images"],
        "size": media_stats["size"],
        "pending_jobs": queued,
        "tags": tag_count,
        "last_added": post_stats["last_added"],
    }


# ---------------------------------------------------------------- tags

def ensure_tag(name: str, kind: str = "auto", color: str | None = None) -> int:
    name = name.strip()
    row = query_one("SELECT id FROM tags WHERE name=?", (name,))
    if row:
        return int(row["id"])
    if color is None:
        count = query_one("SELECT COUNT(*) AS c FROM tags")
        color = TAG_COLORS[int(count["c"]) % len(TAG_COLORS)]
    cur = execute(
        "INSERT INTO tags (name, color, kind, created_at) VALUES (?,?,?,?)",
        (name, color, kind, now()),
    )
    return int(cur.lastrowid)


def set_post_tags(post_id: str, tags: list[tuple[str, float]],
                  source: str = "auto", replace_source: bool = True,
                  replace_all: bool = False) -> None:
    with transaction() as conn:
        if replace_all:
            conn.execute("DELETE FROM post_tags WHERE post_id=?", (post_id,))
        elif replace_source:
            conn.execute(
                "DELETE FROM post_tags WHERE post_id=? AND source=?", (post_id, source)
            )
        for name, score in tags:
            name = name.strip()
            if not name:
                continue
            row = conn.execute("SELECT id FROM tags WHERE name=?", (name,)).fetchone()
            if row:
                tag_id = row["id"]
            else:
                count = conn.execute("SELECT COUNT(*) AS c FROM tags").fetchone()["c"]
                conn.execute(
                    "INSERT INTO tags (name, color, kind, created_at) VALUES (?,?,?,?)",
                    (name, TAG_COLORS[count % len(TAG_COLORS)], source, now()),
                )
                tag_id = conn.execute(
                    "SELECT id FROM tags WHERE name=?", (name,)
                ).fetchone()["id"]
            conn.execute(
                "INSERT INTO post_tags (post_id, tag_id, source, score) VALUES (?,?,?,?) "
                "ON CONFLICT(post_id, tag_id) DO UPDATE SET source=excluded.source,"
                " score=excluded.score",
                (post_id, tag_id, source, score),
            )


def post_tag_names(post_id: str) -> list[str]:
    rows = query(
        "SELECT t.name FROM post_tags pt JOIN tags t ON t.id = pt.tag_id "
        "WHERE pt.post_id=? ORDER BY pt.score DESC, t.name",
        (post_id,),
    )
    return [r["name"] for r in rows]


def tag_counts() -> list[dict]:
    rows = query(
        """
        SELECT t.id, t.name, t.color, t.kind, COUNT(pt.post_id) AS count
        FROM tags t
        LEFT JOIN post_tags pt ON pt.tag_id = t.id
        GROUP BY t.id
        ORDER BY count DESC, t.name
        """
    )
    return [dict(r) for r in rows]


def delete_tag(tag_id: int) -> None:
    with transaction() as conn:
        conn.execute("DELETE FROM post_tags WHERE tag_id=?", (tag_id,))
        conn.execute("DELETE FROM tags WHERE id=?", (tag_id,))


# ---------------------------------------------------------------- jobs

def create_job(
    job_id: str,
    url: str,
    post_id: str | None,
    auto_tag: bool | None = None,
) -> None:
    auto_tag_val = None if auto_tag is None else (1 if auto_tag else 0)
    if _has_column(get_conn(), "jobs", "auto_tag"):
        execute(
            "INSERT INTO jobs (id, url, post_id, status, stage, progress, auto_tag, created_at) "
            "VALUES (?,?,?,?,?,?,?,?)",
            (job_id, url, post_id, "queued", "排队中", 0.0, auto_tag_val, now()),
        )
    else:
        execute(
            "INSERT INTO jobs (id, url, post_id, status, stage, progress, created_at) "
            "VALUES (?,?,?,?,?,?,?)",
            (job_id, url, post_id, "queued", "排队中", 0.0, now()),
        )


def update_job(job_id: str, **fields: Any) -> None:
    if not fields:
        return
    sets = ", ".join(f"{k}=?" for k in fields)
    execute(f"UPDATE jobs SET {sets} WHERE id=?", (*fields.values(), job_id))


def get_job(job_id: str) -> sqlite3.Row | None:
    return query_one("SELECT * FROM jobs WHERE id=?", (job_id,))


def find_active_job_by_post(post_id: str) -> sqlite3.Row | None:
    return query_one(
        "SELECT * FROM jobs WHERE post_id=? AND status IN ('queued','running') "
        "ORDER BY created_at DESC LIMIT 1",
        (post_id,),
    )


def list_jobs(limit: int = 30) -> list[dict]:
    rows = query("SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?", (limit,))
    return [dict(r) for r in rows]


def requeue_stale_jobs() -> int:
    """Jobs left running by a crash/restart go back to the queue."""
    cur = execute(
        "UPDATE jobs SET status='queued', stage='已重新排队', progress=0 "
        "WHERE status IN ('running','queued')"
    )
    return cur.rowcount


def list_queued_jobs() -> list[sqlite3.Row]:
    if _has_column(get_conn(), "jobs", "auto_tag"):
        return query("SELECT id, url, auto_tag FROM jobs WHERE status='queued'")
    return query("SELECT id, url, NULL AS auto_tag FROM jobs WHERE status='queued'")
