"""Java Service 인라인 SQL 파서 — 패턴 1~7 전체 구현.

PRD 섹션 2.1 기준:
  패턴 1: String 단순 할당
  패턴 2: String + 연결 연산자 분산
  패턴 3: StringBuilder / StringBuffer append() 체인
  패턴 4: 조건 분기 동적 SQL (if / 삼항 연산자)
  패턴 5: static final 상수 클래스 참조  (constants_map으로 주입)
  패턴 6: JdbcTemplate 계열 SQL 실행 호출
  패턴 7: 메서드 간 SQL 조각 전달 (재귀 5 depth)
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Optional

from .utils import (
    get_type_name, strip_string_literal, get_block_statements, looks_like_sql, read_file_safe
)
from .sql_meta import analyze_sql

try:
    import javalang
    _JAVALANG_OK = True
except ImportError:
    _JAVALANG_OK = False

# ── 데이터 모델 ────────────────────────────────────────────────────────────────

@dataclass
class DynamicFragment:
    condition: str
    sql: str


@dataclass
class SqlResult:
    pattern_type: str
    jdbc_call: Optional[str]
    dml_type: Optional[str]
    raw_sql: str
    is_dynamic: bool
    dynamic_fragments: list[DynamicFragment]
    tables: list[str]
    columns: list[str]
    where_columns: list[str]
    parse_status: str          # SUCCESS | PARTIAL | FAILED
    source_file: str
    source_line: Optional[int]
    source_type: str = 'JDBC'          # JDBC | MyBatis | Anyframe
    params: list = field(default_factory=list)  # PreparedStatement ? 파라미터

    def to_dict(self) -> dict:
        return {
            'source_type': self.source_type,
            'pattern_type': self.pattern_type,
            'jdbc_call': self.jdbc_call,
            'dml_type': self.dml_type,
            'raw_sql': self.raw_sql,
            'is_dynamic': self.is_dynamic,
            'dynamic_fragments': [
                {'condition': f.condition, 'sql': f.sql} for f in self.dynamic_fragments
            ],
            'tables': self.tables,
            'columns': self.columns,
            'where_columns': self.where_columns,
            'params': self.params,
            'parse_status': self.parse_status,
            'source_file': self.source_file,
            'source_line': self.source_line,
        }


@dataclass
class ServiceMethodResult:
    service_class: str
    service_method: str
    sql_patterns: list[SqlResult]

    def to_dict(self) -> dict:
        return {
            'service_class': self.service_class,
            'service_method': self.service_method,
            'sql_patterns': [s.to_dict() for s in self.sql_patterns],
        }


@dataclass
class ParseFailure:
    source_file: str
    service_method: Optional[str]
    reason: str
    marker: str
    detail: str = ''

    def to_dict(self) -> dict:
        return {
            'source_file': self.source_file,
            'service_method': self.service_method,
            'reason': self.reason,
            'marker': self.marker,
            'detail': self.detail,
        }


# ── JdbcTemplate 탐지 상수 ────────────────────────────────────────────────────

_JDBC_METHODS = {
    'query', 'queryForList', 'queryForObject', 'queryForMap',
    'queryForInt', 'queryForLong', 'queryForRowSet',
    'update', 'batchUpdate', 'execute',
}

# PreparedStatement 생성 메서드 (connection.prepareStatement / prepareCall)
_PSTMT_PREPARE_METHODS = {'prepareStatement', 'prepareCall'}

_SB_TYPES = {'StringBuilder', 'StringBuffer'}
_STRING_TYPE = 'String'

_RUNTIME_DYNAMIC_PATTERNS = re.compile(
    r'(Class\.forName|\.getBytes\(|Base64|MessageDigest|CipherInputStream)',
    re.IGNORECASE,
)


# ── 파일 수준 분석 진입점 ─────────────────────────────────────────────────────

def analyze_java_file(
    file_path: str,
    constants_map: dict[str, str],
) -> tuple[list[ServiceMethodResult], list[ParseFailure]]:
    """
    단일 .java 파일을 분석해 SQL 추출 결과와 파싱 실패 목록을 반환합니다.
    """
    if not _JAVALANG_OK:
        return [], [ParseFailure(
            source_file=file_path,
            service_method=None,
            reason='DEPENDENCY_MISSING',
            marker='[NO_JAVALANG]',
            detail='javalang 패키지가 설치되지 않았습니다.',
        )]

    try:
        source = read_file_safe(file_path)
    except Exception as e:
        return [], [ParseFailure(
            source_file=file_path,
            service_method=None,
            reason='ENCODING_ERROR',
            marker='[ENCODING_ERROR]',
            detail=str(e),
        )]

    try:
        tree = javalang.parse.parse(source)
    except Exception as e:
        return [], [ParseFailure(
            source_file=file_path,
            service_method=None,
            reason='SYNTAX_ERROR',
            marker='[SYNTAX_ERROR]',
            detail=str(e)[:200],
        )]

    results: list[ServiceMethodResult] = []
    failures: list[ParseFailure] = []

    for type_decl in tree.types:
        class_name = type_decl.name

        # 클래스 레벨 상수 수집 (패턴 5 지역 보강)
        local_consts = _collect_class_constants(type_decl)
        merged_consts = {**constants_map, **local_consts}

        methods = getattr(type_decl, 'methods', []) or []
        # 메서드 맵 구축 (패턴 7 재귀용)
        method_map: dict[str, object] = {m.name: m for m in methods}

        for method in methods:
            analyzer = _MethodAnalyzer(
                method=method,
                class_name=class_name,
                file_path=file_path,
                constants_map=merged_consts,
                method_map=method_map,
            )
            sql_list, method_failures = analyzer.analyze()
            results.append(ServiceMethodResult(
                service_class=class_name,
                service_method=method.name,
                sql_patterns=sql_list,
            ))
            failures.extend(method_failures)

    return results, failures


def _collect_class_constants(type_decl) -> dict[str, str]:
    """클래스/인터페이스에서 static final String SQL 상수를 수집합니다 (패턴 5).

    인터페이스 필드는 암묵적으로 public static final이므로 modifiers 확인을 생략합니다.
    """
    consts: dict[str, str] = {}
    fields = getattr(type_decl, 'fields', []) or []

    # InterfaceDeclaration의 필드는 묵시적 static final → modifier 체크 생략
    is_interface = type(type_decl).__name__ == 'InterfaceDeclaration'

    for field in fields:
        if not is_interface:
            mods = getattr(field, 'modifiers', set()) or set()
            if 'static' not in mods or 'final' not in mods:
                continue
        if get_type_name(field.type) != _STRING_TYPE:
            continue

        for decl in field.declarators:
            if decl.initializer is None:
                continue
            val, _ = _resolve_literal_expr(decl.initializer, {})
            if val and looks_like_sql(val):
                consts[decl.name] = val
                consts[f'{type_decl.name}.{decl.name}'] = val

    return consts


# ── 메서드 수준 분석기 ────────────────────────────────────────────────────────

class _MethodAnalyzer:
    """단일 메서드의 SQL을 추출합니다."""

    def __init__(
        self,
        method,
        class_name: str,
        file_path: str,
        constants_map: dict[str, str],
        method_map: dict[str, object],
        depth: int = 0,
    ):
        self.method = method
        self.class_name = class_name
        self.file_path = file_path
        self.constants_map = constants_map
        self.method_map = method_map
        self.depth = depth

        # 변수 컨텍스트
        # var_name → sql text (패턴 1, 2)
        self.string_vars: dict[str, str] = {}
        # var_name → [(text, is_conditional)] (패턴 3, 4)
        self.sb_parts: dict[str, list[tuple[str, bool]]] = {}
        # var_name → has_dynamic_parts
        self.sb_dynamic: dict[str, bool] = {}
        # var_name → pattern type string
        self.var_patterns: dict[str, str] = {}

    # ── 공개 진입점 ──────────────────────────────────────────────────────────

    def analyze(self) -> tuple[list[SqlResult], list[ParseFailure]]:
        body = getattr(self.method, 'body', None) or []
        self._walk(body, is_conditional=False)

        results: list[SqlResult] = []
        failures: list[ParseFailure] = []

        # 모든 MethodInvocation에서 JdbcTemplate / PreparedStatement 호출을 탐지
        for _, node in self.method.filter(javalang.tree.MethodInvocation):
            if self._is_jdbc_call(node):
                result, failure = self._resolve_jdbc_call(node)
            elif self._is_pstmt_prepare_call(node):
                result, failure = self._resolve_pstmt_call(node)
            else:
                continue

            if result:
                results.append(result)
            if failure:
                failures.append(failure)

        return results, failures

    # ── 문장 순회 ────────────────────────────────────────────────────────────

    def _walk(self, stmts, is_conditional: bool) -> None:
        """문장 목록을 순서대로 순회하며 변수 컨텍스트를 구축합니다."""
        if not stmts:
            return
        for stmt in stmts:
            self._process_stmt(stmt, is_conditional)

    def _process_stmt(self, stmt, is_conditional: bool) -> None:
        if stmt is None:
            return

        # 로컬 변수 선언 (패턴 1, 2, 3)
        if isinstance(stmt, javalang.tree.LocalVariableDeclaration):
            self._process_var_decl(stmt)
            return

        # 문장 표현식 (append() 호출, 대입 등)
        if isinstance(stmt, javalang.tree.StatementExpression):
            expr = getattr(stmt, 'expression', None)
            if expr is not None:
                self._process_expr(expr, is_conditional)
            return

        # if 분기 (패턴 4)
        if isinstance(stmt, javalang.tree.IfStatement):
            self._process_if(stmt)
            return

        # for 루프 → [CONDITIONAL] 마킹
        if isinstance(stmt, javalang.tree.ForStatement):
            self._walk(get_block_statements(stmt.body), is_conditional=True)
            return

        # enhanced for (forEach)
        if hasattr(javalang.tree, 'EnhancedForStatement') and isinstance(
            stmt, javalang.tree.EnhancedForStatement
        ):
            self._walk(get_block_statements(stmt.body), is_conditional=True)
            return

        # while
        if isinstance(stmt, javalang.tree.WhileStatement):
            self._walk(get_block_statements(stmt.body), is_conditional=True)
            return

        # 중첩 블록
        if hasattr(stmt, 'statements') and stmt.statements:
            self._walk(stmt.statements, is_conditional)

    def _process_var_decl(self, decl) -> None:
        """LocalVariableDeclaration 처리 (패턴 1, 2, 3)."""
        type_name = get_type_name(decl.type)

        for d in decl.declarators:
            name = d.name

            if type_name in _SB_TYPES:
                # 패턴 3: StringBuilder / StringBuffer
                self.sb_parts[name] = []
                self.sb_dynamic[name] = False
                self.var_patterns[name] = 'STRINGBUILDER_APPEND'

                # new StringBuilder("초기값") 처리
                if isinstance(d.initializer, javalang.tree.ClassCreator):
                    if d.initializer.arguments:
                        text, _ = self._resolve_expr(d.initializer.arguments[0])
                        if text:
                            self.sb_parts[name].append((text, False))
                return

            if type_name == _STRING_TYPE and d.initializer is not None:
                text, has_vars = self._resolve_expr(d.initializer)
                if text and looks_like_sql(text):
                    if isinstance(d.initializer, javalang.tree.BinaryOperation):
                        pattern = 'STRING_CONCAT'  # 패턴 2
                    else:
                        pattern = 'STRING_ASSIGN'  # 패턴 1
                    self.string_vars[name] = text
                    self.var_patterns[name] = pattern

    def _process_expr(self, expr, is_conditional: bool) -> None:
        """표현식 처리 (append() 체인, 대입 등)."""
        if isinstance(expr, javalang.tree.MethodInvocation):
            self._process_method_inv(expr, is_conditional)
        elif isinstance(expr, javalang.tree.Assignment):
            rhs, _ = self._resolve_expr(expr.value)
            target = getattr(expr, 'expressionl', None)
            if target and hasattr(target, 'member'):
                tname = target.member
                if tname in self.string_vars and rhs:
                    self.string_vars[tname] = rhs

    def _process_method_inv(self, node, is_conditional: bool) -> None:
        """MethodInvocation에서 append() 체인을 처리합니다."""
        self._handle_append(node, is_conditional)
        # 체인 selector (.append().append()...)
        selectors = getattr(node, 'selectors', None) or []
        for sel in selectors:
            if isinstance(sel, javalang.tree.MethodInvocation):
                self._handle_append(sel, is_conditional, base_qualifier=self._qualifier(node))

    def _handle_append(self, node, is_conditional: bool, base_qualifier: str = '') -> None:
        """append() 호출을 처리해 sb_parts에 추가합니다."""
        if node.member != 'append':
            return
        qual = base_qualifier or self._qualifier(node)
        if qual not in self.sb_parts:
            return
        if not (getattr(node, 'arguments', None)):
            return
        text, has_vars = self._resolve_expr(node.arguments[0])
        if text:
            self.sb_parts[qual].append((text, is_conditional))
        if has_vars:
            self.sb_dynamic[qual] = True

    def _process_if(self, if_stmt) -> None:
        """if/else 분기를 처리합니다 (패턴 4)."""
        then_stmts = get_block_statements(if_stmt.then_statement)
        self._walk(then_stmts, is_conditional=True)

        else_part = if_stmt.else_statement
        if else_part is not None:
            self._walk(get_block_statements(else_part), is_conditional=True)

    # ── 표현식 해석 ──────────────────────────────────────────────────────────

    def _resolve_expr(self, expr) -> tuple[str, bool]:
        """
        표현식에서 SQL 문자열을 추출합니다.
        반환: (sql_text, has_runtime_variables)
        """
        if expr is None:
            return '', False

        # 문자열 리터럴 (패턴 1, 2)
        if isinstance(expr, javalang.tree.Literal):
            return strip_string_literal(expr.value), False

        # 이진 연산 (패턴 2: "a" + "b" + ...)
        if isinstance(expr, javalang.tree.BinaryOperation):
            if expr.operator == '+':
                left, lv = self._resolve_expr(expr.operandl)
                right, rv = self._resolve_expr(expr.operandr)
                return left + right, lv or rv
            return '', True

        # 변수/필드 참조 (javalang은 FieldAccess가 없고 MemberReference로 통합됨)
        # `sql`         → MemberReference(qualifier='',             member='sql')
        # `SqlConst.SQL` → MemberReference(qualifier='SqlConst',   member='SQL')
        if isinstance(expr, javalang.tree.MemberReference):
            name = expr.member
            qual = getattr(expr, 'qualifier', '') or ''

            # 패턴 5: 클래스.상수 참조 (qualifier가 있는 경우 우선 확인)
            if qual:
                for key in (f'{qual}.{name}', name):
                    if key in self.constants_map:
                        return self.constants_map[key], False
                return '', True

            # 단순 변수 참조
            if name in self.sb_parts:
                return self._assemble_sb(name), self.sb_dynamic.get(name, False)
            if name in self.string_vars:
                return self.string_vars[name], False
            if name in self.constants_map:
                return self.constants_map[name], False
            return '', True

        # 메서드 호출 (sb.toString(), sb.toString().trim())
        if isinstance(expr, javalang.tree.MethodInvocation):
            return self._resolve_method_inv(expr)

        # 삼항 연산자 Ternary
        if hasattr(javalang.tree, 'TernaryExpression') and isinstance(
            expr, javalang.tree.TernaryExpression
        ):
            t, _ = self._resolve_expr(getattr(expr, 'if_true', None))
            f_, _ = self._resolve_expr(getattr(expr, 'if_false', None))
            return (t or f_), True

        return '', True

    def _resolve_method_inv(self, node) -> tuple[str, bool]:
        """MethodInvocation 표현식을 SQL 문자열로 해석합니다."""
        member = node.member
        qual = self._qualifier(node)

        # sb.toString() / sb.toString().trim()
        if member in ('toString', 'trim', 'strip') and qual in self.sb_parts:
            return self._assemble_sb(qual), self.sb_dynamic.get(qual, False)

        # 패턴 7: private 메서드 SQL 조각 반환 (재귀)
        if (
            self.depth < 5
            and member in self.method_map
            and member != self.method.name  # 무한 재귀 방지
        ):
            sub_method = self.method_map[member]
            sub = _MethodAnalyzer(
                method=sub_method,
                class_name=self.class_name,
                file_path=self.file_path,
                constants_map=self.constants_map,
                method_map=self.method_map,
                depth=self.depth + 1,
            )
            # 서브메서드의 return 값을 SQL로 취득
            body = getattr(sub_method, 'body', None) or []
            sub._walk(body, is_conditional=False)
            # ReturnStatement 탐지
            for _, rnode in sub_method.filter(javalang.tree.ReturnStatement):
                ret_text, has_vars = sub._resolve_expr(rnode.expression)
                if ret_text:
                    return ret_text, has_vars
            return '', True

        # 런타임 동적 케이스 감지
        if _RUNTIME_DYNAMIC_PATTERNS.search(member):
            return '', True

        return '', True

    def _assemble_sb(self, var_name: str) -> str:
        """StringBuilder 파트를 연결해 전체 SQL을 반환합니다."""
        return ''.join(text for text, _ in self.sb_parts.get(var_name, []))

    def _qualifier(self, node) -> str:
        """MethodInvocation의 qualifier를 문자열로 반환합니다."""
        q = getattr(node, 'qualifier', None)
        if q is None:
            return ''
        if isinstance(q, str):
            return q
        if hasattr(q, 'member'):
            return q.member
        return ''

    # ── PreparedStatement 호출 처리 ─────────────────────────────────────────

    def _is_pstmt_prepare_call(self, node) -> bool:
        """connection.prepareStatement / prepareCall 호출 탐지."""
        return node.member in _PSTMT_PREPARE_METHODS

    def _resolve_pstmt_call(
        self, node
    ) -> tuple[Optional[SqlResult], Optional[ParseFailure]]:
        """prepareStatement(sql) 호출에서 SQL과 ? 파라미터를 추출합니다."""
        args = getattr(node, 'arguments', None) or []
        if not args:
            return None, None

        sql_arg = args[0]
        sql_text, _ = self._resolve_expr(sql_arg)

        if not sql_text or not looks_like_sql(sql_text):
            return None, None

        dml_type, tables, columns, where_cols = analyze_sql(sql_text)

        # ? 위치 파라미터 목록
        param_count = sql_text.count('?')
        params = [f'?{i + 1}' for i in range(param_count)]

        qual = self._qualifier(node)
        line_num = self._get_line(node)
        status = 'SUCCESS' if tables else 'PARTIAL'

        return SqlResult(
            source_type='JDBC',
            pattern_type='PREPARED_STATEMENT',
            jdbc_call=f'{qual or "conn"}.{node.member}',
            dml_type=dml_type,
            raw_sql=sql_text,
            is_dynamic=False,
            dynamic_fragments=[],
            tables=tables,
            columns=columns,
            where_columns=where_cols,
            params=params,
            parse_status=status,
            source_file=self.file_path,
            source_line=line_num,
        ), None

    # ── JdbcTemplate 호출 처리 ───────────────────────────────────────────────

    def _is_jdbc_call(self, node) -> bool:
        """노드가 JdbcTemplate 계열 호출인지 확인합니다 (패턴 6)."""
        if node.member not in _JDBC_METHODS:
            return False
        qual = self._qualifier(node).lower()
        return bool(qual) and 'jdbc' in qual

    def _resolve_jdbc_call(
        self, node
    ) -> tuple[Optional[SqlResult], Optional[ParseFailure]]:
        """JDBC 호출의 첫 번째 인수에서 SQL을 추출합니다."""
        args = getattr(node, 'arguments', None) or []
        if not args:
            return None, None

        sql_arg = args[0]
        sql_text, has_vars = self._resolve_expr(sql_arg)

        if not sql_text:
            return None, ParseFailure(
                source_file=self.file_path,
                service_method=self.method.name,
                reason='UNRESOLVABLE_SQL',
                marker='[UNRESOLVED]',
                detail=f'{self.class_name}.{self.method.name} — 인수 타입: {type(sql_arg).__name__}',
            )

        if not looks_like_sql(sql_text):
            return None, None

        # 패턴 유형 및 동적 조각 판별
        pattern_type, dynamic_frags = self._get_pattern_and_frags(sql_arg)

        is_dynamic = bool(dynamic_frags) or has_vars
        dml_type, tables, columns, where_cols = analyze_sql(sql_text)

        qual = self._qualifier(node)
        line_num = self._get_line(node)

        status = 'SUCCESS'
        if not tables and dml_type not in ('INSERT',):
            status = 'PARTIAL'

        return SqlResult(
            source_type='JDBC',
            pattern_type=pattern_type,
            jdbc_call=f'{qual}.{node.member}',
            dml_type=dml_type,
            raw_sql=sql_text,
            is_dynamic=is_dynamic,
            dynamic_fragments=dynamic_frags,
            tables=tables,
            columns=columns,
            where_columns=where_cols,
            params=[],
            parse_status=status,
            source_file=self.file_path,
            source_line=line_num,
        ), None

    def _get_pattern_and_frags(self, sql_arg) -> tuple[str, list[DynamicFragment]]:
        """SQL 인수로부터 패턴 유형과 동적 조각을 반환합니다."""
        if isinstance(sql_arg, javalang.tree.Literal):
            return 'STRING_ASSIGN', []

        if isinstance(sql_arg, javalang.tree.BinaryOperation):
            return 'STRING_CONCAT', []

        if isinstance(sql_arg, javalang.tree.MemberReference):
            qual = getattr(sql_arg, 'qualifier', '') or ''
            var_name = sql_arg.member

            # qualifier가 있으면 클래스.상수 참조 (패턴 5)
            if qual:
                return 'CONSTANT_REF', []

            if var_name in self.sb_parts:
                pattern = self.var_patterns.get(var_name, 'STRINGBUILDER_APPEND')
                frags = [
                    DynamicFragment(condition='[CONDITIONAL]', sql=text)
                    for text, is_cond in self.sb_parts[var_name]
                    if is_cond
                ]
                return pattern, frags

            if var_name in self.string_vars:
                return self.var_patterns.get(var_name, 'STRING_ASSIGN'), []

            if var_name in self.constants_map:
                return 'CONSTANT_REF', []

        if isinstance(sql_arg, javalang.tree.MethodInvocation):
            qual = self._qualifier(sql_arg)
            if qual in self.sb_parts:
                pattern = self.var_patterns.get(qual, 'STRINGBUILDER_APPEND')
                frags = [
                    DynamicFragment(condition='[CONDITIONAL]', sql=text)
                    for text, is_cond in self.sb_parts[qual]
                    if is_cond
                ]
                return pattern, frags

        return 'UNKNOWN', []

    @staticmethod
    def _get_line(node) -> Optional[int]:
        pos = getattr(node, 'position', None)
        if pos and hasattr(pos, 'line'):
            return pos.line
        if isinstance(pos, (list, tuple)) and pos:
            return pos[0]
        return None


# ── 리터럴 표현식 헬퍼 (constants_indexer에서도 사용) ───────────────────────

def _resolve_literal_expr(expr, constants_map: dict) -> tuple[str, bool]:
    """최상위 레벨에서 리터럴 표현식을 해석합니다 (상수 수집용)."""
    if expr is None:
        return '', False
    if isinstance(expr, javalang.tree.Literal) if _JAVALANG_OK else False:
        return strip_string_literal(expr.value), False
    if _JAVALANG_OK and isinstance(expr, javalang.tree.BinaryOperation):
        if expr.operator == '+':
            l, lv = _resolve_literal_expr(expr.operandl, constants_map)
            r, rv = _resolve_literal_expr(expr.operandr, constants_map)
            return l + r, lv or rv
    return '', True
