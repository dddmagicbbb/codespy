"""공통 유틸리티: 파일 읽기, 타입 헬퍼, SQL 키워드 감지."""

from __future__ import annotations
import re

# SQL 시작 키워드
_SQL_START = re.compile(
    r'^\s*(SELECT|INSERT\s+INTO|INSERT\s+/\*|UPDATE\s+\w|DELETE\s+FROM|MERGE\s+INTO|CREATE\s+|DROP\s+|TRUNCATE\s+)',
    re.IGNORECASE,
)
# SQL 핵심 키워드 (최소 1개 있어야 SQL로 판단)
_SQL_KEYWORDS = re.compile(
    r'\b(SELECT|FROM|WHERE|INSERT|UPDATE|DELETE|JOIN|GROUP\s+BY|ORDER\s+BY|HAVING|UNION|'
    r'INNER\s+JOIN|LEFT\s+JOIN|RIGHT\s+JOIN|INTO|VALUES|SET)\b',
    re.IGNORECASE,
)


def looks_like_sql(text: str) -> bool:
    """텍스트가 SQL 쿼리인지 휴리스틱으로 판단합니다."""
    if not text or len(text.strip()) < 10:
        return False
    t = text.strip()
    if _SQL_START.match(t):
        return True
    return len(_SQL_KEYWORDS.findall(t)) >= 2


_MAX_FILE_BYTES = 10 * 1024 * 1024  # 10 MB — 이보다 큰 파일은 파싱 생략


def read_file_safe(file_path: str) -> str:
    """인코딩 자동 감지로 파일을 읽습니다 (EUC-KR / UTF-8 혼용 대응).

    Raises FileTooBigError if file exceeds 10 MB.
    """
    import os
    size = os.path.getsize(file_path)
    if size > _MAX_FILE_BYTES:
        raise FileSizeError(f"파일 크기 초과 ({size // 1024 // 1024}MB > 10MB): {file_path}")
    if size == 0:
        return ''

    with open(file_path, 'rb') as f:
        raw = f.read()

    # chardet 우선 시도
    try:
        import chardet
        detected = chardet.detect(raw[:8192])
        encoding = detected.get('encoding') or 'utf-8'
    except ImportError:
        encoding = 'utf-8'

    try:
        return raw.decode(encoding)
    except (UnicodeDecodeError, LookupError):
        return raw.decode('utf-8', errors='replace')


class FileSizeError(OSError):
    """파일이 처리 허용 크기를 초과했을 때 발생합니다."""


def get_type_name(type_node) -> str:
    """javalang 타입 노드에서 클래스 이름 문자열을 반환합니다."""
    if type_node is None:
        return ''
    name = getattr(type_node, 'name', None)
    return name or ''


def strip_string_literal(value: str) -> str:
    """Java 문자열 리터럴에서 따옴표를 제거합니다: '"text"' → 'text'."""
    if value and value.startswith('"') and value.endswith('"') and len(value) >= 2:
        return value[1:-1]
    return ''


def get_block_statements(block) -> list:
    """if/else/for/while 블록에서 statement 목록을 추출합니다."""
    if block is None:
        return []
    if isinstance(block, list):
        return block
    stmts = getattr(block, 'statements', None)
    if stmts is not None:
        return stmts
    return [block]
