"""MyBatis XML Mapper SQL 파서.

MyBatis 매퍼 XML에서 SELECT/INSERT/UPDATE/DELETE 구문을 추출합니다.
동적 SQL 태그(<if>, <foreach>, <choose> 등)를 처리하며 sql_meta로 테이블을 분석합니다.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from .utils import read_file_safe
from .sql_meta import analyze_sql


# ── 데이터 모델 ────────────────────────────────────────────────────────────────

@dataclass
class MyBatisSql:
    namespace: str
    sql_id: str
    full_id: str       # namespace.sql_id
    dml_type: str      # SELECT | INSERT | UPDATE | DELETE
    raw_sql: str       # 동적 태그 제거 후 SQL 텍스트
    is_dynamic: bool   # <if>, <foreach> 등 동적 태그 포함 여부
    tables: list[str]
    source_file: str
    line_no: int

    def to_dict(self) -> dict:
        return {
            'source_type': 'MyBatis',
            'namespace': self.namespace,
            'sql_id': self.sql_id,
            'full_id': self.full_id,
            'dml_type': self.dml_type,
            'raw_sql': self.raw_sql,
            'is_dynamic': self.is_dynamic,
            'tables': self.tables,
            'source_file': self.source_file,
            'line_no': self.line_no,
            'pattern_type': 'MYBATIS_XML',
            'jdbc_call': None,
            'columns': [],
            'where_columns': [],
            'params': [],
            'parse_status': 'SUCCESS' if self.tables else 'PARTIAL',
        }


# ── 탐지·파싱 상수 ─────────────────────────────────────────────────────────────

# MyBatis 3.x (<mapper>) 및 iBatis 2.x (<sqlMap>) 모두 감지
_MAPPER_DETECT_RE = re.compile(
    r'<mapper[\s>/]|<sqlMap[\s>/]'
    r'|<!DOCTYPE\s+(?:mapper|sqlMap)\b'
    r'|mybatis[^\s]*DTD\s+Mapper|ibatis[^\s]*DTD\s+SqlMap',
    re.IGNORECASE,
)

# MyBatis namespace 또는 iBatis sqlMap namespace
_NAMESPACE_RE = re.compile(
    r'<(?:mapper|sqlMap)\s[^>]*namespace\s*=\s*["\']([^"\']+)["\']',
    re.IGNORECASE,
)

_DML_TAGS = ('select', 'insert', 'update', 'delete')

# 동적 SQL 태그
_DYNAMIC_TAGS_RE = re.compile(
    r'<(?:if|choose|when|otherwise|foreach|trim|where|set)\b',
    re.IGNORECASE,
)

# MyBatis 파라미터 #{param} / ${param} → SQL 플레이스홀더로 치환
_MYBATIS_PARAM_RE = re.compile(r'[#$]\{[^}]+\}')

# SQL 조각 선언 태그 (파싱 대상에서 제외)
_SQL_FRAGMENT_RE = re.compile(
    r'<sql\s[^>]*\bid\s*=\s*["\'][^"\']*["\'][^>]*>.*?</sql>',
    re.IGNORECASE | re.DOTALL,
)


_MAPPER_JAVA_DETECT_RE = re.compile(r'@Mapper\b', re.IGNORECASE)
_JAVA_PACKAGE_RE = re.compile(r'^\s*package\s+([\w.]+)\s*;', re.MULTILINE)
_JAVA_INTERFACE_DECL_RE = re.compile(r'(?:public\s+)?interface\s+(\w+)')
# SQL annotation: @Select("...") or @Select("..." + "...")
_SQL_ANN_BLOCK_RE = re.compile(
    r'@(Select|Insert|Update|Delete)\s*\(\s*'
    r'("(?:[^"\\]|\\.)*"(?:\s*\+\s*"(?:[^"\\]|\\.)*")*)',
    re.IGNORECASE,
)
_ANN_METHOD_SKIP = frozenset({
    'if', 'while', 'for', 'switch', 'try', 'catch',
    'return', 'new', 'throw', 'super', 'this', 'synchronized',
    'class', 'interface', 'enum',
})


def _extract_sql_from_annotation_value(ann_body: str) -> str:
    """어노테이션 SQL 문자열 추출 (문자열 연결 포함)."""
    parts = re.findall(r'"((?:[^"\\]|\\.)*)"', ann_body)
    return ' '.join(p.strip() for p in parts if p.strip())


def _find_next_method_name(snippet: str) -> str | None:
    """어노테이션 직후에서 첫 번째 메서드 이름을 추출합니다."""
    end = len(snippet)
    for i, ch in enumerate(snippet):
        if ch in (';', '{'):
            end = i + 1
            break
    target = snippet[:end]
    for m in reversed(list(re.finditer(r'(\w+)\s*\(', target))):
        name = m.group(1)
        if name not in _ANN_METHOD_SKIP:
            return name
    return None


def is_mybatis_file(content: str) -> bool:
    """MyBatis mapper XML 파일인지 판별합니다."""
    return bool(_MAPPER_DETECT_RE.search(content))


def is_mapper_java_file(content: str) -> bool:
    """@Mapper 어노테이션이 있는 Java 인터페이스인지 판별합니다."""
    return bool(_MAPPER_JAVA_DETECT_RE.search(content))


def _extract_namespace(content: str) -> str:
    m = _NAMESPACE_RE.search(content)
    return m.group(1) if m else ''


def _strip_dynamic_tags(xml_body: str) -> str:
    """동적 SQL 태그를 제거하고 SQL 텍스트만 반환합니다.

    <if>, <foreach>, <choose> 등의 태그는 제거하되 내용은 유지합니다.
    <include> 태그는 빈칸으로 치환합니다.
    """
    # <include refid="..."/> 제거
    text = re.sub(r'<include\s[^>]*/>', ' ', xml_body, flags=re.IGNORECASE)
    # CDATA 섹션 언랩
    text = re.sub(r'<!\[CDATA\[(.*?)\]\]>', r'\1', text, flags=re.DOTALL)
    # 동적 태그 + 닫는 태그 제거 (내용 유지)
    dynamic_open = re.compile(
        r'<(?:if|choose|when|otherwise|foreach|trim|where|set)\b[^>]*>',
        re.IGNORECASE,
    )
    dynamic_close = re.compile(
        r'</(?:if|choose|when|otherwise|foreach|trim|where|set)>',
        re.IGNORECASE,
    )
    text = dynamic_open.sub(' ', text)
    text = dynamic_close.sub(' ', text)
    # 나머지 XML 태그 제거
    text = re.sub(r'<[^>]+>', ' ', text)
    # MyBatis 파라미터를 ? 로 치환
    text = _MYBATIS_PARAM_RE.sub('?', text)
    # 공백 정규화
    return re.sub(r'\s+', ' ', text).strip()


def parse_mybatis_file(file_path: str) -> list[MyBatisSql]:
    """단일 MyBatis mapper XML 파일에서 SQL 목록을 추출합니다."""
    try:
        content = read_file_safe(file_path)
    except Exception:
        return []

    if not is_mybatis_file(content):
        return []

    namespace = _extract_namespace(content)

    # <sql> 조각 제거 (select/insert 등 실제 DML 외 조각은 별도 파싱 불필요)
    content_no_fragments = _SQL_FRAGMENT_RE.sub('', content)

    results: list[MyBatisSql] = []

    for dml_tag in _DML_TAGS:
        pattern = re.compile(
            rf'<{dml_tag}\b([^>]*)>(.*?)</{dml_tag}>',
            re.IGNORECASE | re.DOTALL,
        )
        for m in pattern.finditer(content_no_fragments):
            attrs_str = m.group(1)
            xml_body = m.group(2)

            # id 속성 추출
            id_match = re.search(r'\bid\s*=\s*["\']([^"\']+)["\']', attrs_str, re.IGNORECASE)
            if not id_match:
                continue
            sql_id = id_match.group(1)

            line_no = content[:m.start()].count('\n') + 1
            is_dynamic = bool(_DYNAMIC_TAGS_RE.search(xml_body))
            raw_sql = _strip_dynamic_tags(xml_body)

            _, tables, columns, where_cols = analyze_sql(raw_sql)

            full_id = f'{namespace}.{sql_id}' if namespace else sql_id

            results.append(MyBatisSql(
                namespace=namespace,
                sql_id=sql_id,
                full_id=full_id,
                dml_type=dml_tag.upper(),
                raw_sql=raw_sql,
                is_dynamic=is_dynamic,
                tables=tables,
                source_file=file_path,
                line_no=line_no,
            ))

    return results


def parse_mapper_java_file(file_path: str) -> list[MyBatisSql]:
    """@Mapper Java 인터페이스에서 @Select/@Insert/@Update/@Delete 어노테이션 SQL을 추출합니다."""
    try:
        content = read_file_safe(file_path)
    except Exception:
        return []

    if not _MAPPER_JAVA_DETECT_RE.search(content):
        return []

    pkg_m = _JAVA_PACKAGE_RE.search(content)
    pkg = pkg_m.group(1) if pkg_m else ''
    iface_m = _JAVA_INTERFACE_DECL_RE.search(content)
    if not iface_m:
        return []
    iface_name = iface_m.group(1)
    namespace = f'{pkg}.{iface_name}' if pkg else iface_name

    results: list[MyBatisSql] = []

    for m in _SQL_ANN_BLOCK_RE.finditer(content):
        dml_type = m.group(1).upper()
        ann_sql_body = m.group(2)
        ann_end = m.end()

        raw_sql = _extract_sql_from_annotation_value(ann_sql_body)
        if not raw_sql:
            continue

        snippet = content[ann_end:ann_end + 400]
        method_name = _find_next_method_name(snippet)
        if not method_name:
            continue

        line_no = content[:m.start()].count('\n') + 1
        _, tables, columns, where_cols = analyze_sql(raw_sql)
        full_id = f'{namespace}.{method_name}'

        results.append(MyBatisSql(
            namespace=namespace,
            sql_id=method_name,
            full_id=full_id,
            dml_type=dml_type,
            raw_sql=raw_sql,
            is_dynamic=False,
            tables=tables,
            source_file=file_path,
            line_no=line_no,
        ))

    return results


def parse_mapper_java_files(file_paths: list[str]) -> list[MyBatisSql]:
    """여러 Java 파일을 검사해 @Mapper 인터페이스에서 어노테이션 SQL을 추출합니다."""
    results: list[MyBatisSql] = []
    for fp in file_paths:
        try:
            results.extend(parse_mapper_java_file(fp))
        except Exception:
            pass
    return results


def parse_mybatis_files(file_paths: list[str]) -> list[MyBatisSql]:
    """여러 XML 파일을 검사해 MyBatis mapper에서 SQL을 추출합니다."""
    results: list[MyBatisSql] = []
    for fp in file_paths:
        try:
            results.extend(parse_mybatis_file(fp))
        except Exception:
            pass
    return results


def build_mybatis_index(sqls: list[MyBatisSql]) -> dict[str, list[MyBatisSql]]:
    """다층 키 인덱스를 구축합니다.

    키 우선순위:
    1. full_id            (com.example.mapper.UserMapper.selectUserList)
    2. SimpleClass.method (UserMapper.selectUserList)
    3. method_only        (selectUserList)  — 마지막 폴백
    """
    index: dict[str, list[MyBatisSql]] = {}

    def _add(key: str, sql: MyBatisSql) -> None:
        index.setdefault(key, []).append(sql)

    for sql in sqls:
        _add(sql.full_id, sql)

        if '.' in sql.namespace:
            short_ns = sql.namespace.rsplit('.', 1)[-1]
        else:
            short_ns = sql.namespace

        if short_ns:
            _add(f'{short_ns}.{sql.sql_id}', sql)
            # camelCase bean name: UserMapper → userMapper
            bean_ns = short_ns[0].lower() + short_ns[1:]
            _add(f'{bean_ns}.{sql.sql_id}', sql)

        _add(sql.sql_id, sql)

    return index
