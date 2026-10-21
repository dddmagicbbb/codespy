"""디렉토리 수준 배치 프로세서: 상수 인덱싱 + 전체 Java 파일 분석 (병렬 처리 지원)."""

from __future__ import annotations

import os
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Callable, Optional

from .utils import looks_like_sql, read_file_safe, get_type_name, FileSizeError
from .java_analyzer import (
    analyze_java_file,
    ServiceMethodResult,
    ParseFailure,
    _resolve_literal_expr,
)

try:
    import javalang
    _JAVALANG_OK = True
except ImportError:
    _JAVALANG_OK = False

# 병렬 워커 수: CPU 코어 수 기준, 최대 8
_MAX_WORKERS = min(8, max(1, (os.cpu_count() or 2)))

# 파일 하나 분석 타임아웃 (초) — javalang 무한 루프 방어
_FILE_TIMEOUT_SEC = 30


# ── 상수 인덱서 (패턴 5) ──────────────────────────────────────────────────────

def build_constants_index(
    java_files: list[str],
    on_progress: Optional[Callable[[str], None]] = None,
) -> dict[str, str]:
    """모든 .java 파일에서 static final String SQL 상수를 수집합니다.

    반환: { '상수명' → 'SQL 텍스트', '클래스명.상수명' → 'SQL 텍스트', ... }
    """
    if not _JAVALANG_OK:
        return {}

    constants: dict[str, str] = {}

    for file_path in java_files:
        try:
            source = read_file_safe(file_path)
            if not source:
                continue
            tree = javalang.parse.parse(source)
        except Exception:
            continue

        for type_decl in tree.types:
            class_name = type_decl.name
            fields = getattr(type_decl, 'fields', []) or []
            is_interface = type(type_decl).__name__ == 'InterfaceDeclaration'

            for field in fields:
                if not is_interface:
                    mods = getattr(field, 'modifiers', set()) or set()
                    if 'static' not in mods or 'final' not in mods:
                        continue
                if get_type_name(field.type) != 'String':
                    continue

                for decl in field.declarators:
                    if decl.initializer is None:
                        continue
                    val, _ = _resolve_literal_expr(decl.initializer, constants)
                    if val and looks_like_sql(val):
                        key_short = decl.name
                        key_full = f'{class_name}.{decl.name}'
                        constants[key_short] = val
                        constants[key_full] = val

        if on_progress:
            on_progress(file_path)

    return constants


# ── 타임아웃 래퍼 ─────────────────────────────────────────────────────────────

def _analyze_with_timeout(
    file_path: str,
    constants_map: dict[str, str],
    timeout: float = _FILE_TIMEOUT_SEC,
) -> tuple[list[ServiceMethodResult], list[ParseFailure]]:
    """analyze_java_file을 타임아웃 스레드로 실행합니다."""
    result_holder: list = []
    exc_holder: list = []

    def _worker():
        try:
            result_holder.append(analyze_java_file(file_path, constants_map))
        except Exception as e:
            exc_holder.append(e)

    t = threading.Thread(target=_worker, daemon=True)
    t.start()
    t.join(timeout)

    if t.is_alive():
        # 스레드가 살아 있으면 타임아웃으로 간주 (데몬 스레드라 프로세스 종료 시 정리됨)
        return [], [ParseFailure(
            source_file=file_path,
            service_method=None,
            reason='TIMEOUT',
            marker='[TIMEOUT]',
            detail=f'파일 분석이 {timeout}초를 초과했습니다.',
        )]

    if exc_holder:
        raise exc_holder[0]

    return result_holder[0] if result_holder else ([], [])


# ── 배치 프로세서 ─────────────────────────────────────────────────────────────

class AnalysisResult:
    def __init__(self):
        self.service_results: list[ServiceMethodResult] = []
        self.parse_failures: list[ParseFailure] = []
        self.files_processed: int = 0
        self.files_failed: int = 0
        self._lock = threading.Lock()

    def add_file_result(
        self,
        svc_results: list[ServiceMethodResult],
        failures: list[ParseFailure],
    ) -> None:
        with self._lock:
            self.service_results.extend(svc_results)
            self.parse_failures.extend(failures)
            self.files_processed += 1

    def add_file_failure(self, failure: ParseFailure) -> None:
        with self._lock:
            self.parse_failures.append(failure)
            self.files_failed += 1

    def summary(self) -> dict:
        total_sql = sum(len(r.sql_patterns) for r in self.service_results)
        tables: set[str] = set()
        for r in self.service_results:
            for sql in r.sql_patterns:
                tables.update(sql.tables)
        return {
            'files_processed': self.files_processed,
            'files_failed': self.files_failed,
            'methods_analyzed': len(self.service_results),
            'sql_extracted': total_sql,
            'tables_found': len(tables),
            'parse_failures': len(self.parse_failures),
        }


def _classify_error(e: Exception) -> tuple[str, str]:
    """예외를 reason 코드와 마커로 분류합니다."""
    name = type(e).__name__
    if isinstance(e, FileSizeError):
        return 'FILE_TOO_BIG', '[FILE_TOO_BIG]'
    if isinstance(e, UnicodeDecodeError):
        return 'ENCODING_ERROR', '[ENCODING_ERROR]'
    if 'JavaSyntaxError' in name or 'LexerError' in name or 'ParseError' in name:
        return 'SYNTAX_ERROR', '[SYNTAX_ERROR]'
    if isinstance(e, MemoryError):
        return 'MEMORY_ERROR', '[MEMORY_ERROR]'
    return 'UNEXPECTED_ERROR', '[UNEXPECTED_ERROR]'


def process_directory(
    java_files: list[str],
    on_progress: Optional[Callable[[str, int, int], None]] = None,
    parallel: bool = True,
) -> AnalysisResult:
    """소스 디렉토리의 모든 .java 파일을 분석합니다.

    on_progress: (current_file, current_idx, total) 콜백
    parallel: True이면 ThreadPoolExecutor로 병렬 분석 (기본값)
    """
    result = AnalysisResult()

    # Step 1: 상수 인덱스 구축 (순차 — 다른 파일들이 의존)
    constants_map = build_constants_index(java_files)

    total = len(java_files)
    if total == 0:
        return result

    # 소규모(50개 이하)는 순차 처리 (오버헤드 방지)
    use_parallel = parallel and total > 50

    if use_parallel:
        _process_parallel(java_files, constants_map, result, on_progress, total)
    else:
        _process_sequential(java_files, constants_map, result, on_progress, total)

    return result


def _process_sequential(
    java_files: list[str],
    constants_map: dict[str, str],
    result: AnalysisResult,
    on_progress: Optional[Callable],
    total: int,
) -> None:
    for idx, file_path in enumerate(java_files):
        if on_progress:
            on_progress(file_path, idx + 1, total)
        try:
            svc_results, failures = _analyze_with_timeout(file_path, constants_map)
            result.add_file_result(svc_results, failures)
        except Exception as e:
            reason, marker = _classify_error(e)
            result.add_file_failure(ParseFailure(
                source_file=file_path,
                service_method=None,
                reason=reason,
                marker=marker,
                detail=str(e)[:300],
            ))


def _process_parallel(
    java_files: list[str],
    constants_map: dict[str, str],
    result: AnalysisResult,
    on_progress: Optional[Callable],
    total: int,
) -> None:
    completed_count = [0]
    lock = threading.Lock()

    def _task(file_path: str) -> tuple[str, list, list, Exception | None]:
        try:
            svc, fail = _analyze_with_timeout(file_path, constants_map)
            return file_path, svc, fail, None
        except Exception as e:
            return file_path, [], [], e

    with ThreadPoolExecutor(max_workers=_MAX_WORKERS) as executor:
        futures = {executor.submit(_task, fp): fp for fp in java_files}
        for future in as_completed(futures):
            fp, svc_results, failures, exc = future.result()

            with lock:
                completed_count[0] += 1
                idx = completed_count[0]

            if on_progress:
                on_progress(fp, idx, total)

            if exc is not None:
                reason, marker = _classify_error(exc)
                result.add_file_failure(ParseFailure(
                    source_file=fp,
                    service_method=None,
                    reason=reason,
                    marker=marker,
                    detail=str(exc)[:300],
                ))
            else:
                result.add_file_result(svc_results, failures)
