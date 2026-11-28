"""SQL 메타데이터 추출: DML 유형, 테이블명, 컬럼명 (sqlparse + 정규식)."""

from __future__ import annotations
import re

# 테이블명 추출 — FROM/JOIN/INTO/UPDATE/TABLE 뒤 (스키마 한정자 포함: SCHEMA.TABLE)
_TABLE_RE = re.compile(
    r'\b(?:FROM|JOIN|INNER\s+JOIN|LEFT\s+(?:OUTER\s+)?JOIN|RIGHT\s+(?:OUTER\s+)?JOIN'
    r'|FULL\s+(?:OUTER\s+)?JOIN|CROSS\s+JOIN|INTO|UPDATE|TABLE)\s+'
    r'([A-Za-z_#$][A-Za-z0-9_#$]*(?:\.[A-Za-z_#$][A-Za-z0-9_#$]*)*)',
    re.IGNORECASE,
)

# FROM 절 종료 경계 키워드 (콤마 JOIN 추출 시 사용)
_FROM_END_RE = re.compile(
    r'\b(?:WHERE|ORDER|GROUP|HAVING|UNION|EXCEPT|INTERSECT'
    r'|INNER|LEFT|RIGHT|FULL|CROSS|JOIN)\b',
    re.IGNORECASE,
)

# WHERE 절 경계
_WHERE_RE = re.compile(
    r'\bWHERE\b(.*?)(?:\bORDER\s+BY\b|\bGROUP\s+BY\b|\bHAVING\b|$)',
    re.IGNORECASE | re.DOTALL,
)

# WHERE 절 내 컬럼 조건
_WHERE_COL_RE = re.compile(
    r'(?:^|AND|OR|ON)\s*(?:[A-Za-z_][A-Za-z0-9_]*\.)?([A-Za-z_][A-Za-z0-9_$#]*)'
    r'\s*(?:=|<>|!=|>=|<=|>|<|LIKE|IN\s*\(|IS\s+(?:NOT\s+)?NULL|BETWEEN)',
    re.IGNORECASE,
)

_SKIP_WORDS = {
    'SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'IS', 'NULL', 'IN',
    'LIKE', 'BETWEEN', 'EXISTS', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END',
    'JOIN', 'ON', 'SET', 'VALUES', 'INTO', 'UPDATE', 'DELETE',
    # Oracle 예약어·의사 테이블
    'DUAL', 'ROWNUM', 'ROWID', 'SYSDATE', 'SYSTIMESTAMP', 'LEVEL',
    'CONNECT', 'PRIOR', 'DECODE', 'NVL', 'TRIM', 'SUBSTR', 'TO_DATE',
}

_DML_DETECT_RE = re.compile(
    r'^\s*(SELECT|INSERT|UPDATE|DELETE|MERGE|CALL|EXEC)', re.IGNORECASE
)


def analyze_sql(sql_text: str) -> tuple[str | None, list[str], list[str], list[str]]:
    """
    SQL 텍스트를 분석해 (dml_type, tables, columns, where_columns)를 반환합니다.
    """
    cleaned = _clean_sql(sql_text)
    if not cleaned:
        return None, [], [], []

    dml_type = _get_dml_type(cleaned)
    tables = _extract_tables(cleaned)
    columns = _extract_select_columns(cleaned)
    where_cols = _extract_where_columns(cleaned)

    return dml_type, tables, columns, where_cols


_CRUD_ORDER = 'CRUD'

_TARGET_RES: dict[str, re.Pattern] = {
    'INSERT': re.compile(r'\bINSERT\s+(?:/\*.*?\*/\s*)?INTO\s+([A-Za-z_#$][\w#$.]*)', re.IGNORECASE),
    'UPDATE': re.compile(r'\bUPDATE\s+(?:/\*.*?\*/\s*)?([A-Za-z_#$][\w#$.]*)', re.IGNORECASE),
    'DELETE': re.compile(r'\bDELETE\s+(?:/\*.*?\*/\s*)?(?:FROM\s+)?([A-Za-z_#$][\w#$.]*)', re.IGNORECASE),
    'MERGE':  re.compile(r'\bMERGE\s+(?:/\*.*?\*/\s*)?INTO\s+([A-Za-z_#$][\w#$.]*)', re.IGNORECASE),
}
_TARGET_OPS = {'INSERT': 'C', 'UPDATE': 'U', 'DELETE': 'D', 'MERGE': 'CU'}


def merge_crud(a: str, b: str) -> str:
    """두 CRUD 문자열을 합쳐 C·R·U·D 순서로 정렬해 반환합니다 ('RU' + 'C' → 'CRU')."""
    ops = set(a) | set(b)
    return ''.join(op for op in _CRUD_ORDER if op in ops)


def table_crud(sql_text: str, dml_type: str | None, tables: list[str]) -> dict[str, str]:
    """테이블별 CRUD 구분을 반환합니다.

    DML 대상 테이블(INSERT INTO / UPDATE / DELETE FROM / MERGE INTO 뒤)은 C·U·D,
    나머지(서브쿼리·JOIN·SELECT 대상)는 R 로 봅니다.
    예: UPDATE TB_CUST SET X = (SELECT .. FROM TB_ORDER) → {TB_CUST: 'U', TB_ORDER: 'R'}
    """
    dml = (dml_type or '').upper()
    target = ''
    pattern = _TARGET_RES.get(dml)
    if pattern:
        m = pattern.search(_clean_sql(sql_text))
        if m:
            target = m.group(1).upper().split('.')[-1]

    result: dict[str, str] = {}
    for t in tables:
        if t == target:
            result[t] = merge_crud(result.get(t, ''), _TARGET_OPS[dml])
        else:
            result[t] = merge_crud(result.get(t, ''), 'R')
    return result


def _clean_sql(text: str) -> str:
    """SQL 정리: [CONDITIONAL] 마커 제거, 공백 정규화."""
    t = re.sub(r'\[CONDITIONAL\]|\[DYNAMIC\]|\[RUNTIME_DYNAMIC\]', '', text)
    t = re.sub(r'\s+', ' ', t)
    return t.strip()


def _get_dml_type(sql: str) -> str | None:
    """DML 유형을 반환합니다 (SELECT/INSERT/UPDATE/DELETE/MERGE)."""
    try:
        import sqlparse
        parsed = sqlparse.parse(sql)
        if parsed:
            t = parsed[0].get_type()
            if t:
                return t.upper()
    except Exception:
        pass

    m = _DML_DETECT_RE.match(sql)
    return m.group(1).upper() if m else None


def _strip_parens(text: str) -> str:
    """괄호로 감싸진 내용(서브쿼리 등)을 공백으로 치환합니다."""
    result: list[str] = []
    depth = 0
    for ch in text:
        if ch == '(':
            depth += 1
        elif ch == ')':
            if depth > 0:
                depth -= 1
        elif depth == 0:
            result.append(ch)
    return ''.join(result)


def _add_table(name_raw: str, tables: list[str]) -> None:
    """정규화된 테이블명을 중복 없이 추가합니다."""
    name = name_raw.upper().split('.')[-1].strip('()')
    if name and name not in _SKIP_WORDS and name not in tables:
        tables.append(name)


def _extract_tables(sql: str) -> list[str]:
    """FROM/JOIN/INTO/UPDATE 뒤의 테이블명을 추출합니다.

    - SCHEMA.TABLE_NAME → 마지막 세그먼트만 사용
    - 구식 Oracle 콤마 JOIN(FROM A, B, C) 지원
    """
    tables: list[str] = []

    # ── 1. 기본 패턴: FROM·JOIN·INTO·UPDATE·TABLE 키워드 뒤 테이블 ──────────────
    for m in _TABLE_RE.finditer(sql):
        _add_table(m.group(1), tables)

    # ── 2. 구식 Oracle 콤마 JOIN: FROM A alias, B alias, C ────────────────────
    # FROM 이후 경계 키워드까지 스캔, 괄호 내 서브쿼리는 제거 후 콤마로 분할
    for from_m in re.finditer(r'\bFROM\b', sql, re.IGNORECASE):
        pos = from_m.end()

        # 괄호 depth 추적하며 경계 키워드 탐색
        depth = 0
        end = len(sql)
        i = pos
        while i < len(sql):
            c = sql[i]
            if c == '(':
                depth += 1
            elif c == ')':
                depth -= 1
                if depth < 0:  # 상위 괄호 밖으로 나감
                    end = i
                    break
            elif depth == 0:
                if _FROM_END_RE.match(sql[i:]):
                    end = i
                    break
            i += 1

        from_clause = sql[pos:end]
        flat = _strip_parens(from_clause)   # 서브쿼리 제거

        # 콤마 분할, 첫 번째는 _TABLE_RE가 이미 처리
        parts = flat.split(',')
        for part in parts[1:]:
            part = part.strip()
            tok = re.match(r'([A-Za-z_#$][A-Za-z0-9_#$.]*)', part)
            if tok:
                _add_table(tok.group(1), tables)

    return tables


def _extract_select_columns(sql: str) -> list[str]:
    """SELECT ~ FROM 사이의 컬럼명을 추출합니다."""
    m = re.search(r'\bSELECT\b(.*?)\bFROM\b', sql, re.IGNORECASE | re.DOTALL)
    if not m:
        return []

    select_clause = m.group(1).strip()
    if select_clause == '*':
        return ['*']

    columns = []
    for raw_col in select_clause.split(','):
        col = raw_col.strip()
        # AS 별칭 제거
        col = re.split(r'\s+AS\s+', col, flags=re.IGNORECASE)[0].strip()
        # 테이블 접두사 제거 (A.USER_ID → USER_ID)
        if '.' in col:
            col = col.split('.')[-1].strip()
        # 함수 호출 등 복잡한 표현 제외
        if col and re.match(r'^[A-Za-z_][A-Za-z0-9_$#]*$', col):
            col = col.upper()
            if col not in _SKIP_WORDS and col not in columns:
                columns.append(col)

    return columns


def _extract_where_columns(sql: str) -> list[str]:
    """WHERE 절의 조건 컬럼명을 추출합니다."""
    m = _WHERE_RE.search(sql)
    if not m:
        return []

    where_part = m.group(1)
    cols = []
    for cm in _WHERE_COL_RE.finditer(' ' + where_part):
        col = cm.group(1).upper()
        if col not in _SKIP_WORDS and col not in cols:
            cols.append(col)
    return cols
