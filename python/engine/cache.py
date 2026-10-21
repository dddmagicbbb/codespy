"""SQLite 기반 분석 결과 캐시."""

from __future__ import annotations

import json
import os
import sqlite3
from datetime import datetime, timezone


_SCHEMA = """
CREATE TABLE IF NOT EXISTS analysis_cache (
    source_dir  TEXT NOT NULL,
    phase       INTEGER NOT NULL,
    analyzed_at TEXT NOT NULL,
    result_json TEXT NOT NULL,
    PRIMARY KEY (source_dir, phase)
);
"""


def _get_db_path(source_dir: str) -> str:
    """캐시 DB 경로: source_dir 내 .codespy/cache.db"""
    db_dir = os.path.join(source_dir, '.codespy')
    os.makedirs(db_dir, exist_ok=True)
    return os.path.join(db_dir, 'cache.db')


def _connect(db_path: str) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path)
    conn.execute(_SCHEMA)
    conn.commit()
    return conn


def save_result(source_dir: str, phase: int, result: dict) -> None:
    """분석 결과를 SQLite 캐시에 저장합니다."""
    db_path = _get_db_path(source_dir)
    conn = _connect(db_path)
    try:
        conn.execute(
            """
            INSERT OR REPLACE INTO analysis_cache (source_dir, phase, analyzed_at, result_json)
            VALUES (?, ?, ?, ?)
            """,
            (
                source_dir,
                phase,
                datetime.now(timezone.utc).isoformat(),
                json.dumps(result, ensure_ascii=False),
            ),
        )
        conn.commit()
    finally:
        conn.close()


def load_result(source_dir: str, phase: int) -> dict | None:
    """캐시된 분석 결과를 로드합니다. 없으면 None."""
    db_path = _get_db_path(source_dir)
    if not os.path.exists(db_path):
        return None
    conn = _connect(db_path)
    try:
        row = conn.execute(
            "SELECT result_json, analyzed_at FROM analysis_cache WHERE source_dir = ? AND phase = ?",
            (source_dir, phase),
        ).fetchone()
        if row:
            result = json.loads(row[0])
            result['_cached_at'] = row[1]
            return result
        return None
    finally:
        conn.close()


def invalidate(source_dir: str, phase: int | None = None) -> None:
    """캐시를 무효화합니다. phase=None이면 해당 source_dir 전체 삭제."""
    db_path = _get_db_path(source_dir)
    if not os.path.exists(db_path):
        return
    conn = _connect(db_path)
    try:
        if phase is None:
            conn.execute("DELETE FROM analysis_cache WHERE source_dir = ?", (source_dir,))
        else:
            conn.execute(
                "DELETE FROM analysis_cache WHERE source_dir = ? AND phase = ?",
                (source_dir, phase),
            )
        conn.commit()
    finally:
        conn.close()
