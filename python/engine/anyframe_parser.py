"""Anyframe queryService + *-queries.xml Velocity 템플릿 SQL 파서.

지원 패턴:
  - Java: queryService.find/update/remove/create/paginate("queryId", vo)
  - Java: commonDao.select/insert/update/delete("queryId", vo)  ← 공통 DAO 중간 계층
  - XML : <query-service><statement id="queryId">SQL</statement>
  - XML : <queries><query id="queryId"><statement>SQL</statement></query>
  - Velocity 동적 구문: #if, #foreach, $param, :namedParam
"""
from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field

from .utils import read_file_safe
from .sql_meta import analyze_sql

# ── 정규식 상수 ───────────────────────────────────────────────────────────────

# queryService.find("queryId", ...) — 메서드명 다양하게 허용
_QS_CALL_RE = re.compile(
    r'queryService\s*\.\s*'
    r'(find\w*|update\w*|remove\w*|create\w*|execute\w*|paginate\w*'
    r'|getList\w*|insert\w*|delete\w*|select\w*|retrieve\w*)\s*'
    r'\(\s*"([^"]+)"',
    re.MULTILINE,
)

# commonDao / abstractDao / egovDao 등 공통 DAO 빈을 통한 호출 패턴
# e.g. commonDao.select("selectGrpCodeList", params)
_DAO_CALL_RE = re.compile(
    r'(?:\w*[Dd][Aa][Oo]\w*|super|this)\s*\.\s*'
    r'(select\w*|insert\w*|update\w*|delete\w*|execute\w*|find\w*|query\w*'
    r'|retrieve\w*|list\w*|count\w*|batch\w*|paginate\w*|save\w*|remove\w*|create\w*)\s*'
    r'\(\s*"([^"]+)"',
    re.MULTILINE,
)

# 클래스 선언 탐지
_CLASS_DEF_RE = re.compile(
    r'(?:public|protected|private)?\s*(?:abstract\s+)?class\s+(\w+)',
)

# 메서드 선언 탐지 (반환 타입 + 이름 + 괄호)
_METHOD_DEF_RE = re.compile(
    r'(?:(?:public|protected|private|static|final|synchronized|abstract)\s+)+'
    r'[\w<>\[\],\s]+?\s+(\w+)\s*\([^)]*\)\s*(?:throws[^{]*)?\s*\{',
    re.MULTILINE,
)

# Velocity 조건문 추출
_VEL_IF_RE    = re.compile(r'#if\s*\(([^)]+)\)', re.IGNORECASE)
_VEL_FOREACH_RE = re.compile(r'#foreach\s*\(\s*\$(\w+)\s+in\s+([^)]+)\)', re.IGNORECASE)

# Velocity / Anyframe 파라미터
_VEL_PARAM_RE  = re.compile(r'\$\{?(\w[\w.]*)\}?')   # $param  $vo.field
_NAMED_PARAM_RE = re.compile(r':(\w+)')               # :namedParam

# Anyframe 쿼리 파일 탐지 — 다양한 포맷 모두 커버
# 1) <query-service>  2) <queryservice  3) anyframejava.org 네임스페이스
# 4) <query id="..."> + <statement> 조합  5) <statement id="...">
_ANYFRAME_DETECT_RE = re.compile(
    r'<query-?service[\s>]'           # <query-service> or <queryservice>
    r'|anyframejava\.org'             # xmlns namespace
    r'|anyframe-query-service'        # DTD entity
    r'|<statement\s+id='             # <statement id="...">
    r'|<query\b[^>]+\bid\s*=',       # <query id="..."> (MyBatis 아닌 구조)
    re.IGNORECASE,
)

# SQL 앞뒤 공백 정리
_WS_RE = re.compile(r'\s+')


# ── 데이터 모델 ───────────────────────────────────────────────────────────────

@dataclass
class AnyframeSql:
    query_id:      str
    raw_sql:       str
    dml_type:      str
    params:        list[str]      = field(default_factory=list)
    dynamic_logic: str            = ''
    is_dynamic:    bool           = False
    tables:        list[str]      = field(default_factory=list)
    source_file:   str            = ''
    line_no:       int            = 0

    def to_dict(self) -> dict:
        return {
            'source_type':    'Anyframe',
            'pattern_type':   'ANYFRAME_VELOCITY',
            'sql_id':         self.query_id,
            'full_id':        self.query_id,
            'dml_type':       self.dml_type,
            'raw_sql':        self.raw_sql,
            'params':         self.params,
            'dynamic_logic':  self.dynamic_logic,
            'is_dynamic':     self.is_dynamic,
            'tables':         self.tables,
            'source_file':    self.source_file,
            'line_no':        self.line_no,
            'jdbc_call':      None,
            'columns':        [],
            'where_columns':  [],
            'parse_status':   'SUCCESS',
        }


# ── Anyframe XML 파싱 ─────────────────────────────────────────────────────────

def is_anyframe_file(content: str) -> bool:
    """*-queries.xml 등 Anyframe 쿼리 파일인지 판별합니다."""
    return bool(_ANYFRAME_DETECT_RE.search(content[:4096]))


def _extract_velocity_info(sql_raw: str) -> tuple[list[str], str, bool]:
    """Velocity 파라미터, 조건 요약, 동적 여부를 추출합니다."""
    params: list[str] = []
    seen: set[str] = set()

    for m in _VEL_PARAM_RE.finditer(sql_raw):
        p = m.group(1)
        if p not in seen and not p.startswith('!'):
            seen.add(p)
            params.append('$' + p)

    for m in _NAMED_PARAM_RE.finditer(sql_raw):
        p = m.group(1)
        if p not in seen:
            seen.add(p)
            params.append(':' + p)

    # 조건문 요약
    conditions: list[str] = []
    for m in _VEL_IF_RE.finditer(sql_raw):
        conditions.append(f'#if({m.group(1).strip()})')
    for m in _VEL_FOREACH_RE.finditer(sql_raw):
        conditions.append(f'#foreach(${m.group(1)} in {m.group(2).strip()})')

    is_dynamic = bool(conditions)
    dynamic_logic = ' | '.join(conditions) if conditions else ''
    return params, dynamic_logic, is_dynamic


def _clean_sql(raw: str) -> str:
    """Velocity 태그를 제거하고 SQL을 정리합니다."""
    # Velocity 지시문 제거 (#if, #else, #end, #foreach, #set 등)
    cleaned = re.sub(r'#\w+[^\n]*', ' ', raw)
    cleaned = _WS_RE.sub(' ', cleaned).strip()
    return cleaned


def parse_anyframe_file(file_path: str) -> list[AnyframeSql]:
    """단일 Anyframe *-queries.xml 파일에서 SQL 목록을 추출합니다."""
    try:
        content = read_file_safe(file_path)
    except Exception:
        return []

    if not is_anyframe_file(content):
        return []

    results: list[AnyframeSql] = []

    # ── 방식 1: ElementTree 파싱 ─────────────────────────────────────────────
    try:
        root = ET.fromstring(content.encode('utf-8', errors='replace'))

        def _tag(el: ET.Element) -> str:
            """네임스페이스를 제거한 소문자 태그명."""
            return re.sub(r'\{[^}]+\}', '', el.tag).lower()

        def _collect_queries(node: ET.Element) -> None:
            """재귀적으로 <query id="..."><statement> 패턴을 탐색합니다.

            지원 구조:
              A) root > statement[id]              (<statement id="...">SQL)
              B) root > query[id] > statement      (2-depth)
              C) root > queries > query[id] > statement  (3-depth, Anyframe 표준)
              D) 임의 깊이 재귀                    (커스텀 네임스페이스 포함)
            """
            tag = _tag(node)

            # A) <statement id="...">SQL
            if tag == 'statement':
                qid = node.get('id') or node.get('ID', '')
                if qid:
                    raw_text = (node.text or '').strip()
                    if raw_text:
                        results.append(_build_anyframe_sql(qid, raw_text, file_path))
                return

            # B/C) <query id="..."> → 자식 <statement> 에서 SQL 추출
            if tag == 'query':
                qid = node.get('id') or node.get('ID', '')
                if qid:
                    for child in node:
                        if _tag(child) == 'statement':
                            raw_text = (child.text or '').strip()
                            if raw_text:
                                results.append(_build_anyframe_sql(qid, raw_text, file_path))
                    return  # query 하위를 더 재귀하지 않음

            # 그 외 컨테이너 태그(queryservice, queries 등) → 자식 재귀 탐색
            for child in node:
                _collect_queries(child)

        _collect_queries(root)

    except ET.ParseError:
        pass  # Regex 폴백으로 처리

    # ── 방식 2: Regex 폴백 (DTD 포함 / 깨진 XML 케이스) ────────────────────
    if not results:
        # <query id="..."> ... <statement>SQL</statement> ... </query>
        query_re = re.compile(
            r'<query\b[^>]*\bid\s*=\s*["\']([^"\']+)["\'][^>]*>'
            r'.*?<statement[^>]*>(.*?)</statement>',
            re.DOTALL | re.IGNORECASE,
        )
        for m in query_re.finditer(content):
            qid      = m.group(1).strip()
            raw_text = m.group(2).strip()
            if qid and raw_text:
                results.append(_build_anyframe_sql(
                    qid, raw_text, file_path,
                    line_no=content[:m.start()].count('\n') + 1,
                ))

        # <statement id="...">SQL</statement> (구버전 Anyframe)
        if not results:
            stmt_re = re.compile(
                r'<statement[^>]*\bid\s*=\s*["\']([^"\']+)["\'][^>]*>(.*?)</statement>',
                re.DOTALL | re.IGNORECASE,
            )
            for m in stmt_re.finditer(content):
                qid      = m.group(1).strip()
                raw_text = m.group(2).strip()
                if qid and raw_text:
                    results.append(_build_anyframe_sql(
                        qid, raw_text, file_path,
                        line_no=content[:m.start()].count('\n') + 1,
                    ))

    return results


def _build_anyframe_sql(
    query_id: str,
    raw_text: str,
    source_file: str,
    line_no: int = 0,
) -> AnyframeSql:
    """raw Velocity SQL 텍스트로부터 AnyframeSql 객체를 생성합니다."""
    params, dynamic_logic, is_dynamic = _extract_velocity_info(raw_text)
    clean = _clean_sql(raw_text)
    dml_type, tables, _, _ = analyze_sql(clean)
    return AnyframeSql(
        query_id=query_id,
        raw_sql=raw_text,
        dml_type=dml_type or 'UNKNOWN',
        params=params,
        dynamic_logic=dynamic_logic,
        is_dynamic=is_dynamic,
        tables=tables,
        source_file=source_file,
        line_no=line_no,
    )


def parse_anyframe_files(file_paths: list[str]) -> list[AnyframeSql]:
    """여러 파일에서 Anyframe SQL을 일괄 추출합니다."""
    results: list[AnyframeSql] = []
    for fp in file_paths:
        try:
            results.extend(parse_anyframe_file(fp))
        except Exception:
            pass
    return results


def build_anyframe_index(sqls: list[AnyframeSql]) -> dict[str, AnyframeSql]:
    """queryId → AnyframeSql 인덱스를 구축합니다.

    키: 전체 ID ("NS.queryId") 및 단순 ID ("queryId") 두 가지 모두 등록.
    """
    idx: dict[str, AnyframeSql] = {}
    for sql in sqls:
        idx[sql.query_id] = sql
        # 점(.) 구분 마지막 세그먼트만으로도 검색 허용
        short = sql.query_id.rsplit('.', 1)[-1]
        if short != sql.query_id:
            idx.setdefault(short, sql)
    return idx


# ── Java queryService 호출 탐지 ───────────────────────────────────────────────

def _get_method_positions(content: str) -> list[tuple[int, str]]:
    """Java 파일에서 메서드 선언 위치(줄 번호, 메서드명) 목록을 반환합니다."""
    positions: list[tuple[int, str]] = []
    for m in _METHOD_DEF_RE.finditer(content):
        line_no = content[:m.start()].count('\n') + 1
        positions.append((line_no, m.group(1)))
    return sorted(positions, key=lambda x: x[0])


def _enclosing_method(line_no: int, method_positions: list[tuple[int, str]]) -> str:
    """주어진 줄 번호가 속한 메서드명을 반환합니다."""
    name = ''
    for pos, mname in method_positions:
        if pos <= line_no:
            name = mname
        else:
            break
    return name


def parse_anyframe_callers(
    java_files: list[str],
) -> dict[str, dict[str, list[str]]]:
    """Java 파일에서 queryService / commonDao 호출을 분석해 호출 맵을 반환합니다.

    지원 패턴:
      - queryService.find("queryId", ...)
      - commonDao.select("queryId", ...)  ← Anyframe commonDao 중간 계층

    반환 형태: {class_name_lower: {method_name: [query_id, ...]}}
    """
    caller_map: dict[str, dict[str, list[str]]] = {}

    for fp in java_files:
        try:
            content = read_file_safe(fp)
        except Exception:
            continue

        has_qs  = 'queryService' in content
        has_dao = 'dao' in content.lower()
        if not has_qs and not has_dao:
            continue

        # 클래스명 추출
        cm = _CLASS_DEF_RE.search(content)
        class_name = cm.group(1) if cm else ''
        class_key  = class_name.lower()

        # 메서드 위치 목록
        method_positions = _get_method_positions(content)

        def _register(match: re.Match, query_id_group: int) -> None:
            line_no  = content[:match.start()].count('\n') + 1
            query_id = match.group(query_id_group).strip()
            method   = _enclosing_method(line_no, method_positions) or '__top__'
            caller_map.setdefault(class_key, {}).setdefault(method, [])
            if query_id not in caller_map[class_key][method]:
                caller_map[class_key][method].append(query_id)

        if has_qs:
            for m in _QS_CALL_RE.finditer(content):
                _register(m, 2)

        if has_dao:
            for m in _DAO_CALL_RE.finditer(content):
                _register(m, 2)

    return caller_map
