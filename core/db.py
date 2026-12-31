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

SCHEMA_VERSION = 5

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
    visual_caption   TEXT DEFAULT '',
    vlm_analyzed_at  TEXT,
    status           TEXT DEFAULT 'ready',
    error            TEXT,
    source           TEXT,
    tagged_at        TEXT,
    added_at         TEXT,
    deleted_at       TEXT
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

CREATE TABLE IF NOT EXISTS media_annotations (
    id             TEXT PRIMARY KEY,
    post_id        TEXT NOT NULL,
    media_position INTEGER NOT NULL DEFAULT 0,
    shape          TEXT NOT NULL DEFAULT 'pin',
    x              REAL NOT NULL,
    y              REAL NOT NULL,
    w              REAL NOT NULL DEFAULT 0.0,
    h              REAL NOT NULL DEFAULT 0.0,
    text           TEXT NOT NULL DEFAULT '',
    color          TEXT DEFAULT '#ffffff',
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_media_annotations_post
    ON media_annotations(post_id, media_position, created_at);

CREATE TABLE IF NOT EXISTS canvas_nodes (
    board_key   TEXT NOT NULL DEFAULT 'all',
    post_id     TEXT NOT NULL,
    x           REAL NOT NULL,
    y           REAL NOT NULL,
    z_index     INTEGER NOT NULL DEFAULT 0,
    updated_at  TEXT NOT NULL,
    PRIMARY KEY (board_key, post_id)
);

CREATE TABLE IF NOT EXISTS canvas_notes (
    id          TEXT PRIMARY KEY,
    board_key   TEXT NOT NULL DEFAULT 'all',
    x           REAL NOT NULL,
    y           REAL NOT NULL,
    text        TEXT NOT NULL DEFAULT '',
    color       TEXT DEFAULT '#ffffff',
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_canvas_notes_board
    ON canvas_notes(board_key, created_at);
"""

FTS_SCHEMA = """
CREATE VIRTUAL TABLE IF NOT EXISTS posts_fts USING fts5(
    id,
    text,
    author_handle,
    author_name,
    visual_caption,
    content='posts',
    content_rowid='rowid',
    tokenize='trigram'
);

CREATE TRIGGER IF NOT EXISTS posts_fts_ai AFTER INSERT ON posts BEGIN
    INSERT INTO posts_fts(rowid, id, text, author_handle, author_name, visual_caption)
    VALUES (
        new.rowid,
        COALESCE(new.id, ''),
        COALESCE(new.text, ''),
        COALESCE(new.author_handle, ''),
        COALESCE(new.author_name, ''),
        COALESCE(new.visual_caption, '')
    );
END;

CREATE TRIGGER IF NOT EXISTS posts_fts_ad AFTER DELETE ON posts BEGIN
    INSERT INTO posts_fts(posts_fts, rowid, id, text, author_handle, author_name, visual_caption)
    VALUES (
        'delete',
        old.rowid,
        COALESCE(old.id, ''),
        COALESCE(old.text, ''),
        COALESCE(old.author_handle, ''),
        COALESCE(old.author_name, ''),
        COALESCE(old.visual_caption, '')
    );
END;

CREATE TRIGGER IF NOT EXISTS posts_fts_au AFTER UPDATE OF id, text, author_handle, author_name, visual_caption ON posts BEGIN
    INSERT INTO posts_fts(posts_fts, rowid, id, text, author_handle, author_name, visual_caption)
    VALUES (
        'delete',
        old.rowid,
        COALESCE(old.id, ''),
        COALESCE(old.text, ''),
        COALESCE(old.author_handle, ''),
        COALESCE(old.author_name, ''),
        COALESCE(old.visual_caption, '')
    );
    INSERT INTO posts_fts(rowid, id, text, author_handle, author_name, visual_caption)
    VALUES (
        new.rowid,
        COALESCE(new.id, ''),
        COALESCE(new.text, ''),
        COALESCE(new.author_handle, ''),
        COALESCE(new.author_name, ''),
        COALESCE(new.visual_caption, '')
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


def _fts_has_visual_caption(conn: sqlite3.Connection) -> bool:
    if not _has_fts(conn):
        return False
    cols = conn.execute("PRAGMA table_info(posts_fts)").fetchall()
    return any(row["name"] == "visual_caption" for row in cols)


def _run_migrations(conn: sqlite3.Connection) -> None:
    version = int(conn.execute("PRAGMA user_version").fetchone()[0])

    # Migration 1: persist auto_tag preference on jobs for crash recovery.
    if not _has_column(conn, "jobs", "auto_tag"):
        conn.execute("ALTER TABLE jobs ADD COLUMN auto_tag INTEGER")

    # Migration 3: persist per-media dominant color swatches (JSON array of HEX codes).
    if not _has_column(conn, "media", "swatches"):
        conn.execute("ALTER TABLE media ADD COLUMN swatches TEXT")

    # Migration 4: persist optional VLM visual captions and upgrade FTS5 index.
    if not _has_column(conn, "posts", "visual_caption"):
        conn.execute("ALTER TABLE posts ADD COLUMN visual_caption TEXT DEFAULT ''")
    if not _has_column(conn, "posts", "vlm_analyzed_at"):
        conn.execute("ALTER TABLE posts ADD COLUMN vlm_analyzed_at TEXT")

    # Migration 2 + 4: SQLite FTS5 trigram index covering text, author, and visual_caption.
    if version < 4 or not _fts_has_visual_caption(conn):
        try:
            conn.executescript(
                """
                DROP TRIGGER IF EXISTS posts_fts_ai;
                DROP TRIGGER IF EXISTS posts_fts_ad;
                DROP TRIGGER IF EXISTS posts_fts_au;
                DROP TABLE IF EXISTS posts_fts;
                """
            )
            conn.executescript(FTS_SCHEMA)
            conn.execute("INSERT INTO posts_fts(posts_fts) VALUES('rebuild')")
        except sqlite3.OperationalError:
            # Older SQLite builds without FTS5/trigram cleanly fall back to LIKE.
            pass

    # Migration 5: soft-delete column + index (new v5 tables are created by SCHEMA above).
    if not _has_column(conn, "posts", "deleted_at"):
        conn.execute("ALTER TABLE posts ADD COLUMN deleted_at TEXT")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_posts_deleted ON posts(deleted_at)")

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
        "poster_path", "note", "visual_caption", "vlm_analyzed_at",
        "status", "error", "source", "tagged_at", "added_at", "deleted_at",
    ]
    values = {c: post.get(c) for c in cols}
    values["added_at"] = values["added_at"] or now()
    placeholders = ", ".join(f":{c}" for c in cols)
    preserve_cols = {"visual_caption", "vlm_analyzed_at", "deleted_at"}
    update_parts = []
    for c in cols:
        if c == "id":
            continue
        if c in preserve_cols:
            update_parts.append(
                f"{c}=CASE WHEN excluded.{c} IS NOT NULL THEN excluded.{c} ELSE posts.{c} END"
            )
        else:
            update_parts.append(f"{c}=excluded.{c}")
    updates = ", ".join(update_parts)
    execute_named(
        f"INSERT INTO posts ({', '.join(cols)}) VALUES ({placeholders}) "
        f"ON CONFLICT(id) DO UPDATE SET {updates}",
        values,
    )


def update_post_visual_analysis(
    post_id: str,
    visual_caption: str,
    analyzed_at: str | None = None,
) -> None:
    execute(
        "UPDATE posts SET visual_caption=?, vlm_analyzed_at=? WHERE id=?",
        (visual_caption, analyzed_at or now(), post_id),
    )


def list_posts_for_visual_analysis(
    *,
    limit: int = 20,
    force: bool = False,
) -> list[sqlite3.Row]:
    where = [
        "p.status = 'ready'",
        "p.deleted_at IS NULL",
        "EXISTS (SELECT 1 FROM media m WHERE m.post_id = p.id AND (m.kind = 'image' OR p.poster_path IS NOT NULL OR m.kind = 'video'))",
    ]
    if not force:
        where.append("(p.vlm_analyzed_at IS NULL OR TRIM(p.vlm_analyzed_at) = '')")
    return query(
        f"""
        SELECT p.* FROM posts p
        WHERE {' AND '.join(where)}
        ORDER BY COALESCE(p.added_at, p.created_at) DESC
        LIMIT ?
        """,
        (limit,),
    )


def count_posts_missing_visual() -> int:
    row = query_one(
        """
        SELECT COUNT(*) AS c FROM posts p
        WHERE p.status = 'ready'
          AND p.deleted_at IS NULL
          AND (p.vlm_analyzed_at IS NULL OR TRIM(p.vlm_analyzed_at) = '')
          AND EXISTS (
              SELECT 1 FROM media m
              WHERE m.post_id = p.id AND (m.kind = 'image' OR p.poster_path IS NOT NULL OR m.kind = 'video')
          )
        """
    )
    return int(row["c"]) if row else 0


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
        SELECT m.*, p.poster_path, p.status AS post_status, p.deleted_at AS post_deleted_at
        FROM media m
        JOIN posts p ON p.id = m.post_id
        WHERE m.id = ?
        """,
        (media_id,),
    )


def get_media_by_ids(media_ids: list[int]) -> list[sqlite3.Row]:
    """Fetch multiple media rows along with parent post metadata, preserving input order."""
    cleaned: list[int] = []
    seen: set[int] = set()
    for mid in media_ids:
        try:
            val = int(mid)
        except (TypeError, ValueError):
            continue
        if val > 0 and val not in seen:
            seen.add(val)
            cleaned.append(val)
    if not cleaned:
        return []
    placeholders = ",".join("?" * len(cleaned))
    rows = query(
        f"""
        SELECT m.*, p.poster_path, p.status AS post_status, p.note AS post_note,
               p.url AS post_url, p.author_handle, p.author_name, p.source AS post_source
        FROM media m
        JOIN posts p ON p.id = m.post_id
        WHERE m.id IN ({placeholders}) AND p.deleted_at IS NULL
        """,
        cleaned,
    )
    by_id = {int(r["id"]): r for r in rows}
    return [by_id[mid] for mid in cleaned if mid in by_id]


def update_media_swatches(media_id: int, swatches: list[str] | str | None) -> None:
    from .palette import serialize_swatches

    swatches_json = serialize_swatches(swatches)
    execute("UPDATE media SET swatches=? WHERE id=?", (swatches_json, media_id))


def list_media_for_palette_backfill(
    *, limit: int = 200, force: bool = False, before_id: int | None = None
) -> list[sqlite3.Row]:
    where = ["p.status = 'ready'", "p.deleted_at IS NULL"]
    params: list[Any] = []
    if not force:
        where.append("(m.swatches IS NULL OR TRIM(m.swatches) = '')")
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


def get_palette_stats() -> dict[str, int]:
    """Return swatch coverage counts across media belonging to ready posts."""
    row = query_one(
        """
        SELECT
            COUNT(*) AS total_media,
            COALESCE(SUM(CASE
                WHEN m.swatches IS NOT NULL
                 AND TRIM(m.swatches) != ''
                 AND TRIM(m.swatches) != '[]'
                THEN 1 ELSE 0 END), 0) AS with_swatches,
            COALESCE(SUM(CASE
                WHEN TRIM(COALESCE(m.swatches, '')) = '[]'
                THEN 1 ELSE 0 END), 0) AS empty_swatches,
            COALESCE(SUM(CASE
                WHEN m.swatches IS NULL OR TRIM(m.swatches) = ''
                THEN 1 ELSE 0 END), 0) AS missing_swatches
        FROM media m
        JOIN posts p ON p.id = m.post_id
        WHERE p.status = 'ready' AND p.deleted_at IS NULL
        """
    )
    if not row:
        return {
            "total_media": 0,
            "with_swatches": 0,
            "empty_swatches": 0,
            "missing_swatches": 0,
        }
    return {
        "total_media": int(row["total_media"]),
        "with_swatches": int(row["with_swatches"]),
        "empty_swatches": int(row["empty_swatches"]),
        "missing_swatches": int(row["missing_swatches"]),
    }


def _platform_filter_sql(platform: str) -> str | None:
    if platform == "threads":
        return "(LOWER(COALESCE(p.source, '')) = 'threads' OR p.id LIKE 'threads_%')"
    if platform == "xiaohongshu":
        return "(LOWER(COALESCE(p.source, '')) = 'xiaohongshu' OR p.id LIKE 'xhs_%')"
    if platform == "x":
        return (
            "(p.id NOT LIKE 'threads_%' AND p.id NOT LIKE 'xhs_%' AND ("
            "LOWER(COALESCE(p.source, '')) IN ('syndication', 'ytdlp', 'x')"
            " OR (TRIM(COALESCE(p.source, '')) = '' AND ("
            "(p.id != '' AND p.id NOT GLOB '*[^0-9]*')"
            " OR LOWER(COALESCE(p.url, '')) LIKE '%x.com/%'"
            " OR LOWER(COALESCE(p.url, '')) LIKE '%twitter.com/%'"
            "))))"
        )
    return None


def _aspect_ratio_sql(alias: str, aspect: str) -> str | None:
    if aspect == "landscape":
        return f"({alias}.width * 100 > {alias}.height * 118)"
    if aspect == "square":
        return f"({alias}.width * 100 >= {alias}.height * 85 AND {alias}.width * 100 <= {alias}.height * 118)"
    if aspect == "portrait":
        return f"({alias}.width * 100 >= {alias}.height * 45 AND {alias}.width * 100 < {alias}.height * 85)"
    if aspect == "tall":
        return f"({alias}.width * 100 < {alias}.height * 45)"
    return None


def soft_delete_post(post_id: str) -> str | None:
    """Mark a post as soft-deleted, preserving media, annotations, and canvas coordinates."""
    row = get_post(post_id)
    if not row:
        return None
    ts = now()
    execute("UPDATE posts SET deleted_at=? WHERE id=?", (ts, post_id))
    return ts


def restore_post(post_id: str) -> sqlite3.Row | None:
    """Clear deleted_at on a soft-deleted post and return the restored row."""
    row = get_post(post_id)
    if not row:
        return None
    execute("UPDATE posts SET deleted_at=NULL WHERE id=?", (post_id,))
    return get_post(post_id)


def list_trashed_posts() -> list[sqlite3.Row]:
    """Return all soft-deleted posts ordered by deletion time descending."""
    return query("SELECT * FROM posts WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC")


def delete_post_records(post_id: str) -> None:
    """Atomically remove annotations, canvas nodes, post_tags, media and post rows."""
    with transaction() as conn:
        conn.execute("DELETE FROM media_annotations WHERE post_id=?", (post_id,))
        conn.execute("DELETE FROM canvas_nodes WHERE post_id=?", (post_id,))
        conn.execute("DELETE FROM post_tags WHERE post_id=?", (post_id,))
        conn.execute("DELETE FROM media WHERE post_id=?", (post_id,))
        conn.execute("DELETE FROM posts WHERE id=?", (post_id,))


def query_posts_rows(
    *,
    tag: str | None = None,
    q: str | None = None,
    kind: str | None = None,
    author: str | None = None,
    platform: str | None = None,
    aspect: str | None = None,
    color: str | None = None,
    color_threshold: float = 95.0,
    sort: str = "new",
    limit: int = 60,
    offset: int = 0,
    only_ready: bool = False,
    has_note: bool = False,
    search_note: bool = False,
    added_after: str | None = None,
    deleted: str = "exclude",
) -> tuple[int, list[sqlite3.Row], dict[str, list[str]], dict[str, list[sqlite3.Row]]]:
    """Query filtered/sorted posts with batch-loaded tags and media."""
    from .palette import min_color_distance, normalize_hex_color, parse_swatches

    conn = get_conn()
    where: list[str] = []
    params: list[Any] = []
    if only_ready:
        where.append("p.status = 'ready'")
        where.append("p.deleted_at IS NULL")
    elif deleted == "only":
        where.append("p.deleted_at IS NOT NULL")
    else:
        where.append("p.deleted_at IS NULL")
    if has_note:
        where.append("TRIM(COALESCE(p.note, '')) != ''")
    if added_after:
        added_clean = added_after.strip()
        if added_clean:
            where.append("p.added_at >= ?")
            params.append(added_clean)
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
            needle = f"%{q_stripped.lower()}%"
            if use_fts:
                fts_expr = '"' + q_stripped.replace('"', '""') + '"'
                if search_note:
                    where.append(
                        "(p.rowid IN (SELECT rowid FROM posts_fts WHERE posts_fts MATCH ?)"
                        " OR LOWER(COALESCE(p.note, '')) LIKE ?)"
                    )
                    params += [fts_expr, needle]
                else:
                    where.append("p.rowid IN (SELECT rowid FROM posts_fts WHERE posts_fts MATCH ?)")
                    params.append(fts_expr)
            else:
                note_clause = " OR LOWER(COALESCE(p.note, '')) LIKE ?" if search_note else ""
                where.append(
                    "(LOWER(p.text) LIKE ? OR LOWER(p.author_handle) LIKE ?"
                    " OR LOWER(p.author_name) LIKE ? OR LOWER(COALESCE(p.visual_caption, '')) LIKE ?"
                    f"{note_clause} OR p.id LIKE ?)"
                )
                params += [needle, needle, needle, needle]
                if search_note:
                    params.append(needle)
                params.append(f"%{q_stripped}%")
    if kind:
        where.append("p.media_kind = ?")
        params.append(kind)
    if author:
        author_norm = author.strip().lstrip("@")
        if author_norm:
            where.append("LOWER(LTRIM(COALESCE(p.author_handle, ''), '@')) = LOWER(?)")
            params.append(author_norm)
    if platform:
        plat_sql = _platform_filter_sql(platform)
        if plat_sql:
            where.append(plat_sql)
    if aspect:
        m_cond = _aspect_ratio_sql("m", aspect)
        p_cond = _aspect_ratio_sql("p", aspect)
        if m_cond and p_cond:
            where.append(
                f"(EXISTS (SELECT 1 FROM media m WHERE m.post_id = p.id"
                f" AND m.width > 0 AND m.height > 0 AND {m_cond})"
                f" OR (COALESCE(p.media_kind, '') != 'text'"
                f" AND NOT EXISTS (SELECT 1 FROM media m WHERE m.post_id = p.id"
                f" AND m.width > 0 AND m.height > 0)"
                f" AND p.width > 0 AND p.height > 0 AND {p_cond}))"
            )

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
        FROM posts WHERE author_handle IS NOT NULL AND deleted_at IS NULL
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
        WHERE deleted_at IS NULL
        """
    )
    media_stats = query_one(
        """
        SELECT
            COALESCE(SUM(m.filesize), 0) AS size,
            COUNT(DISTINCT CASE WHEN m.kind='video' THEN m.post_id END) AS videos,
            COALESCE(SUM(CASE WHEN m.kind='image' THEN 1 ELSE 0 END), 0) AS images
        FROM media m
        JOIN posts p ON p.id = m.post_id
        WHERE p.deleted_at IS NULL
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
        protected_ids: set[int] = set()
        if not replace_all and source != "manual":
            protected_sources = ("manual", "vlm") if source == "auto" else ("manual",)
            ph = ",".join("?" * len(protected_sources))
            protected_ids = {
                int(r["tag_id"])
                for r in conn.execute(
                    f"SELECT tag_id FROM post_tags WHERE post_id=? AND source IN ({ph})",
                    (post_id, *protected_sources),
                ).fetchall()
            }
        for name, score in tags:
            name = name.strip()
            if not name:
                continue
            row = conn.execute("SELECT id FROM tags WHERE name=?", (name,)).fetchone()
            if row:
                tag_id = int(row["id"])
            else:
                count = conn.execute("SELECT COUNT(*) AS c FROM tags").fetchone()["c"]
                conn.execute(
                    "INSERT INTO tags (name, color, kind, created_at) VALUES (?,?,?,?)",
                    (name, TAG_COLORS[count % len(TAG_COLORS)], source, now()),
                )
                tag_id = int(
                    conn.execute("SELECT id FROM tags WHERE name=?", (name,)).fetchone()["id"]
                )
            if tag_id in protected_ids:
                continue
            conn.execute(
                "INSERT INTO post_tags (post_id, tag_id, source, score) VALUES (?,?,?,?) "
                "ON CONFLICT(post_id, tag_id) DO UPDATE SET source=excluded.source,"
                " score=excluded.score",
                (post_id, tag_id, source, score),
            )
        # Clean up orphaned VLM-created tags with zero remaining posts.
        if source == "vlm" or replace_all:
            conn.execute(
                "DELETE FROM tags WHERE kind='vlm' "
                "AND id NOT IN (SELECT DISTINCT tag_id FROM post_tags)"
            )


def post_tag_names(post_id: str) -> list[str]:
    rows = query(
        "SELECT t.name FROM post_tags pt JOIN tags t ON t.id = pt.tag_id "
        "WHERE pt.post_id=? ORDER BY pt.score DESC, t.name",
        (post_id,),
    )
    return [r["name"] for r in rows]


def tag_counts(*, only_ready: bool = False) -> list[dict]:
    if only_ready:
        rows = query(
            """
            SELECT t.id, t.name, t.color, t.kind,
                   COUNT(CASE WHEN p.status = 'ready' AND p.deleted_at IS NULL THEN 1 END) AS count
            FROM tags t
            LEFT JOIN post_tags pt ON pt.tag_id = t.id
            LEFT JOIN posts p ON p.id = pt.post_id
            GROUP BY t.id
            ORDER BY count DESC, t.name
            """
        )
        return [dict(r) for r in rows]
    rows = query(
        """
        SELECT t.id, t.name, t.color, t.kind,
               COUNT(CASE WHEN pt.post_id IS NOT NULL AND p.deleted_at IS NULL THEN 1 END) AS count
        FROM tags t
        LEFT JOIN post_tags pt ON pt.tag_id = t.id
        LEFT JOIN posts p ON p.id = pt.post_id
        GROUP BY t.id
        ORDER BY count DESC, t.name
        """
    )
    return [dict(r) for r in rows]


def get_mcp_library_breakdown() -> dict[str, Any]:
    """Return read-only design & coverage breakdown across ready posts for MCP."""
    x_sql = _platform_filter_sql("x")
    th_sql = _platform_filter_sql("threads")
    xhs_sql = _platform_filter_sql("xiaohongshu")
    p_row = query_one(
        f"""
        SELECT
            COUNT(*) AS ready_posts,
            COALESCE(SUM(CASE WHEN media_kind = 'image' THEN 1 ELSE 0 END), 0) AS images,
            COALESCE(SUM(CASE WHEN media_kind = 'video' THEN 1 ELSE 0 END), 0) AS videos,
            COALESCE(SUM(CASE WHEN media_kind = 'mixed' THEN 1 ELSE 0 END), 0) AS mixed,
            COALESCE(SUM(CASE WHEN media_kind = 'text' THEN 1 ELSE 0 END), 0) AS text_only,
            COALESCE(SUM(CASE WHEN TRIM(COALESCE(note, '')) != '' THEN 1 ELSE 0 END), 0) AS with_note,
            COALESCE(SUM(CASE WHEN TRIM(COALESCE(visual_caption, '')) != '' THEN 1 ELSE 0 END), 0) AS with_visual_caption,
            COALESCE(SUM(CASE WHEN {x_sql} THEN 1 ELSE 0 END), 0) AS plat_x,
            COALESCE(SUM(CASE WHEN {th_sql} THEN 1 ELSE 0 END), 0) AS plat_threads,
            COALESCE(SUM(CASE WHEN {xhs_sql} THEN 1 ELSE 0 END), 0) AS plat_xhs
        FROM posts p
        WHERE p.status = 'ready' AND p.deleted_at IS NULL
        """
    )
    ready_posts = int(p_row["ready_posts"]) if p_row else 0
    plat_x = int(p_row["plat_x"]) if p_row else 0
    plat_threads = int(p_row["plat_threads"]) if p_row else 0
    plat_xhs = int(p_row["plat_xhs"]) if p_row else 0
    plat_other = max(0, ready_posts - plat_x - plat_threads - plat_xhs)

    aspect_counts: dict[str, int] = {}
    for aspect in ("landscape", "portrait", "square", "tall"):
        m_cond = _aspect_ratio_sql("m", aspect)
        p_cond = _aspect_ratio_sql("p", aspect)
        a_row = query_one(
            f"""
            SELECT COUNT(*) AS c FROM posts p
            WHERE p.status = 'ready' AND p.deleted_at IS NULL AND (
                EXISTS (SELECT 1 FROM media m WHERE m.post_id = p.id
                        AND m.width > 0 AND m.height > 0 AND {m_cond})
                OR (COALESCE(p.media_kind, '') != 'text'
                    AND NOT EXISTS (SELECT 1 FROM media m WHERE m.post_id = p.id
                                    AND m.width > 0 AND m.height > 0)
                    AND p.width > 0 AND p.height > 0 AND {p_cond})
            )
            """
        )
        aspect_counts[aspect] = int(a_row["c"]) if a_row else 0

    pal = get_palette_stats()
    top_authors = query(
        """
        SELECT author_handle, author_name, COUNT(*) AS count
        FROM posts
        WHERE status = 'ready' AND deleted_at IS NULL AND TRIM(COALESCE(author_handle, '')) != ''
        GROUP BY LOWER(LTRIM(author_handle, '@'))
        ORDER BY count DESC, author_handle ASC
        LIMIT 10
        """
    )
    return {
        "ready_posts": ready_posts,
        "total_media": pal["total_media"],
        "images": int(p_row["images"]) if p_row else 0,
        "videos": int(p_row["videos"]) if p_row else 0,
        "mixed": int(p_row["mixed"]) if p_row else 0,
        "text_only": int(p_row["text_only"]) if p_row else 0,
        "platforms": {
            "x": plat_x,
            "threads": plat_threads,
            "xiaohongshu": plat_xhs,
            "other": plat_other,
        },
        "aspects": aspect_counts,
        "coverage": {
            "with_note": int(p_row["with_note"]) if p_row else 0,
            "with_visual_caption": int(p_row["with_visual_caption"]) if p_row else 0,
            "with_swatches_media": pal["with_swatches"],
            "total_ready_media": pal["total_media"],
        },
        "top_authors": [
            {
                "author_handle": r["author_handle"],
                "author_name": r["author_name"],
                "count": int(r["count"]),
            }
            for r in top_authors
        ],
    }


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


# ---------------------------------------------------------------- media annotations

def list_media_annotations(post_id: str) -> list[dict]:
    rows = query(
        """
        SELECT * FROM media_annotations
        WHERE post_id=?
        ORDER BY media_position ASC, created_at ASC, id ASC
        """,
        (post_id,),
    )
    return [dict(r) for r in rows]


def get_media_annotation(post_id: str, ann_id: str) -> sqlite3.Row | None:
    return query_one(
        "SELECT * FROM media_annotations WHERE id=? AND post_id=?",
        (ann_id, post_id),
    )


def create_media_annotation(ann: dict) -> dict:
    ts = ann.get("created_at") or now()
    updated = ann.get("updated_at") or ts
    execute(
        """
        INSERT INTO media_annotations
            (id, post_id, media_position, shape, x, y, w, h, text, color, created_at, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
        """,
        (
            ann["id"],
            ann["post_id"],
            int(ann.get("media_position", 0)),
            ann.get("shape", "pin"),
            float(ann["x"]),
            float(ann["y"]),
            float(ann.get("w", 0.0)),
            float(ann.get("h", 0.0)),
            ann.get("text", ""),
            ann.get("color", "#ffffff"),
            ts,
            updated,
        ),
    )
    row = get_media_annotation(ann["post_id"], ann["id"])
    return dict(row) if row is not None else {**ann, "created_at": ts, "updated_at": updated}


def update_media_annotation(post_id: str, ann_id: str, fields: dict[str, Any]) -> dict | None:
    allowed = {"media_position", "shape", "x", "y", "w", "h", "text", "color"}
    updates = {k: v for k, v in fields.items() if k in allowed}
    updates["updated_at"] = now()
    sets = ", ".join(f"{k}=?" for k in updates)
    cur = execute(
        f"UPDATE media_annotations SET {sets} WHERE id=? AND post_id=?",
        (*updates.values(), ann_id, post_id),
    )
    if cur.rowcount == 0:
        return None
    row = get_media_annotation(post_id, ann_id)
    return dict(row) if row is not None else None


def delete_media_annotation(post_id: str, ann_id: str) -> bool:
    cur = execute(
        "DELETE FROM media_annotations WHERE id=? AND post_id=?",
        (ann_id, post_id),
    )
    return cur.rowcount > 0


def annotation_count_for_post(post_id: str) -> int:
    try:
        row = query_one(
            "SELECT COUNT(*) AS c FROM media_annotations WHERE post_id=?",
            (post_id,),
        )
    except sqlite3.OperationalError:
        return 0
    return int(row["c"]) if row else 0


def annotation_counts_for_posts(post_ids: list[str]) -> dict[str, int]:
    counts: dict[str, int] = {pid: 0 for pid in post_ids}
    if not post_ids:
        return counts
    try:
        for start in range(0, len(post_ids), 500):
            chunk = post_ids[start : start + 500]
            placeholders = ",".join("?" * len(chunk))
            for r in query(
                f"SELECT post_id, COUNT(*) AS c FROM media_annotations "
                f"WHERE post_id IN ({placeholders}) GROUP BY post_id",
                chunk,
            ):
                counts[r["post_id"]] = int(r["c"])
    except sqlite3.OperationalError:
        return counts
    return counts


# ---------------------------------------------------------------- infinite canvas

def list_canvas_nodes(board_key: str = "all") -> list[dict]:
    rows = query(
        """
        SELECT n.board_key, n.post_id, n.x, n.y, n.z_index, n.updated_at
        FROM canvas_nodes n
        LEFT JOIN posts p ON p.id = n.post_id
        WHERE n.board_key = ? AND p.deleted_at IS NULL
        ORDER BY n.z_index ASC, n.updated_at ASC, n.post_id ASC
        """,
        (board_key,),
    )
    return [dict(r) for r in rows]


def upsert_canvas_nodes(board_key: str, nodes: list[dict[str, Any]]) -> int:
    if not nodes:
        return 0
    ts = now()
    with transaction() as conn:
        for node in nodes:
            conn.execute(
                """
                INSERT INTO canvas_nodes (board_key, post_id, x, y, z_index, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(board_key, post_id) DO UPDATE SET
                    x=excluded.x,
                    y=excluded.y,
                    z_index=excluded.z_index,
                    updated_at=excluded.updated_at
                """,
                (
                    board_key,
                    str(node["post_id"]),
                    float(node["x"]),
                    float(node["y"]),
                    int(node.get("z_index", 0)),
                    ts,
                ),
            )
    return len(nodes)


def list_canvas_notes(board_key: str = "all") -> list[dict]:
    rows = query(
        """
        SELECT * FROM canvas_notes
        WHERE board_key = ?
        ORDER BY created_at ASC, id ASC
        """,
        (board_key,),
    )
    return [dict(r) for r in rows]


def get_canvas_note(note_id: str) -> sqlite3.Row | None:
    return query_one("SELECT * FROM canvas_notes WHERE id=?", (note_id,))


def create_canvas_note(note: dict[str, Any]) -> dict:
    ts = note.get("created_at") or now()
    updated = note.get("updated_at") or ts
    execute(
        """
        INSERT INTO canvas_notes (id, board_key, x, y, text, color, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            note["id"],
            note.get("board_key", "all"),
            float(note["x"]),
            float(note["y"]),
            note.get("text", ""),
            note.get("color", "#ffffff"),
            ts,
            updated,
        ),
    )
    row = get_canvas_note(note["id"])
    return dict(row) if row is not None else {**note, "created_at": ts, "updated_at": updated}


def update_canvas_note(note_id: str, fields: dict[str, Any]) -> dict | None:
    allowed = {"x", "y", "text", "color"}
    updates = {k: v for k, v in fields.items() if k in allowed}
    updates["updated_at"] = now()
    sets = ", ".join(f"{k}=?" for k in updates)
    cur = execute(
        f"UPDATE canvas_notes SET {sets} WHERE id=?",
        (*updates.values(), note_id),
    )
    if cur.rowcount == 0:
        return None
    row = get_canvas_note(note_id)
    return dict(row) if row is not None else None


def delete_canvas_note(note_id: str) -> bool:
    cur = execute("DELETE FROM canvas_notes WHERE id=?", (note_id,))
    return cur.rowcount > 0
