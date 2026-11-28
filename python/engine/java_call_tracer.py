"""Java 호출 추적기 — Controller → Service(Impl) → DAO → SQL ID 를 필드 타입으로 따라갑니다.

chain_builder 의 이름 추측(userService → userMapper) 과 달리, 클래스의 필드 선언과
@Service("이름") / implements 관계로 실제 호출 대상을 찾아 계층을 끝까지 따라갑니다.

  - 인터페이스 → 구현체 : implements 또는 @Service/@Repository 빈 이름으로 해석
  - 모듈 간 호출       : 필드 타입이 다른 패키지 클래스여도 그대로 추적 (CustServiceImpl → OrderDao)
  - SQL ID 문자열 호출 : sqlSession.selectList("cust.selectCustList") → MyBatis 인덱스 조회
  - 인라인 SQL         : "SELECT ..." + "FROM ..." 문자열 연결 (Java 메서드 / JSP 스크립틀릿)
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass, field

from .sql_meta import analyze_sql, table_crud
from .utils import looks_like_sql, read_file_safe


# ── 데이터 모델 ────────────────────────────────────────────────────────────────

@dataclass
class JavaMethod:
    name: str
    body: str
    line_no: int


@dataclass
class JavaClass:
    name: str
    package: str
    file_path: str
    is_interface: bool
    annotations: list[str]
    bean_name: str
    implements: list[str]
    fields: dict[str, str] = field(default_factory=dict)       # 필드명 → 타입(단순 이름)
    methods: dict[str, JavaMethod] = field(default_factory=dict)

    @property
    def layer(self) -> str:
        if 'Controller' in self.annotations or 'RestController' in self.annotations:
            return 'Controller'
        if 'Service' in self.annotations:
            return 'Service'
        if 'Repository' in self.annotations or 'Mapper' in self.annotations:
            return 'DAO'
        n = self.name
        if n.endswith('Controller'):
            return 'Controller'
        if n.endswith(('ServiceImpl', 'Service', 'Svc', 'Bo', 'BO')):
            return 'Service'
        if n.endswith(('Dao', 'DAO', 'Mapper', 'Repository')):
            return 'DAO'
        return 'Class'


# ── 소스 전처리 ────────────────────────────────────────────────────────────────

def mask_comments(src: str) -> str:
    """주석을 공백으로 지웁니다 (줄 번호·문자열은 유지). "http://" 같은 문자열 안의 // 는 건드리지 않습니다."""
    out: list[str] = []
    i, n = 0, len(src)
    while i < n:
        ch = src[i]
        nxt = src[i + 1] if i + 1 < n else ''
        if ch in ('"', "'"):
            j = i + 1
            while j < n and src[j] != ch and src[j] != '\n':
                j += 2 if src[j] == '\\' else 1
            out.append(src[i:j + 1])
            i = j + 1
        elif ch == '/' and nxt == '/':
            j = src.find('\n', i)
            j = n if j < 0 else j
            out.append(' ' * (j - i))
            i = j
        elif ch == '/' and nxt == '*':
            j = src.find('*/', i + 2)
            j = n if j < 0 else j + 2
            out.append(re.sub(r'[^\n]', ' ', src[i:j]))
            i = j
        else:
            out.append(ch)
            i += 1
    return ''.join(out)


def mask_strings(src: str) -> str:
    """문자열 리터럴 내용을 공백으로 지웁니다 (괄호·중괄호 짝 맞추기용, 따옴표는 유지)."""
    return re.sub(
        r'"(?:[^"\\\n]|\\.)*"|\'(?:[^\'\\\n]|\\.)*\'',
        lambda m: m.group(0)[0] + ' ' * (len(m.group(0)) - 2) + m.group(0)[-1],
        src,
    )


def match_brace(masked: str, open_pos: int) -> int:
    """masked[open_pos] 의 '{' 와 짝인 '}' 위치를 반환합니다. 없으면 len(masked)."""
    depth = 0
    for i in range(open_pos, len(masked)):
        c = masked[i]
        if c == '{':
            depth += 1
        elif c == '}':
            depth -= 1
            if depth == 0:
                return i
    return len(masked)


# ── 인라인 SQL 추출 ────────────────────────────────────────────────────────────

# "..." + "..." 로 이어지는 문자열 연결
_STR_CONCAT_RE = re.compile(r'"(?:[^"\\\n]|\\.)*"(?:\s*\+\s*"(?:[^"\\\n]|\\.)*")*')
_STR_LIT_RE = re.compile(r'"((?:[^"\\\n]|\\.)*)"')


def extract_inline_sqls(code: str) -> list[tuple[str, int]]:
    """코드에서 SQL 로 보이는 문자열(연결 포함)을 찾아 (sql, 상대 줄번호) 목록으로 반환합니다."""
    results: list[tuple[str, int]] = []
    for m in _STR_CONCAT_RE.finditer(code):
        text = ' '.join(p.strip() for p in _STR_LIT_RE.findall(m.group(0)))
        text = re.sub(r'\s+', ' ', text).strip()
        if looks_like_sql(text):
            results.append((text, code[:m.start()].count('\n')))
    return results


def make_sql_entry(
    sql_id: str, raw_sql: str, dml_type: str | None, tables: list[str],
    source_file: str, line_no: int, source_type: str, call: str = '', found: bool = True,
) -> dict:
    return {
        'sql_id': sql_id,
        'source_type': source_type,     # MyBatis | INLINE
        'dml_type': dml_type or '',
        'tables': tables,
        'table_ops': table_crud(raw_sql, dml_type, tables) if raw_sql else {},
        'raw_sql': raw_sql,
        'source_file': source_file,
        'line_no': line_no,
        'call': call,
        'found': found,
    }


def inline_sql_entries(code: str, source_file: str, base_line: int, label: str) -> list[dict]:
    entries = []
    for sql, rel_line in extract_inline_sqls(code):
        dml, tables, _, _ = analyze_sql(sql)
        if not tables:   # "selectCustList" 같은 로그 문자열 배제
            continue
        entries.append(make_sql_entry(
            f'{label}#SQL{len(entries) + 1}', sql, dml, tables, source_file, base_line + rel_line, 'INLINE',
        ))
    return entries


# ── 클래스 파서 ────────────────────────────────────────────────────────────────

_PACKAGE_RE = re.compile(r'^\s*package\s+([\w.]+)\s*;', re.MULTILINE)
_TYPE_DECL_RE = re.compile(
    r'((?:@\w+(?:\s*\([^)]*\))?\s*)*)'
    r'(?:public\s+|protected\s+|private\s+|abstract\s+|final\s+|static\s+)*'
    r'(class|interface)\s+(\w+)'
    r'(?:\s*<[^{]*?>)?'
    r'(?:\s+extends\s+([\w.<>,\s]+?))?'
    r'(?:\s+implements\s+([\w.<>,\s]+?))?\s*\{',
)
_ANN_RE = re.compile(r'@(\w+)(?:\s*\(\s*(?:value\s*=\s*)?"([^"]*)"[^)]*\))?')
_FIELD_RE = re.compile(
    r'(?:@\w+(?:\s*\([^)]*\))?\s*)*'
    r'(?:(?:private|protected|public|static|final|transient|volatile)\s+)*'
    r'([A-Z][\w.]*(?:\s*<[^;=(){}]*>)?)\s+(\w+)\s*(?:=[^;]*)?;'
)
_RESOURCE_NAME_RE = re.compile(r'@(?:Resource|Qualifier)\s*\(\s*(?:name\s*=\s*|value\s*=\s*)?"(\w+)"')
_METHOD_HEAD_RE = re.compile(r'(\w+)\s*\([^()]*\)\s*(?:throws\s+[\w.,\s]+)?$')
_NOT_METHODS = frozenset({'if', 'for', 'while', 'switch', 'catch', 'synchronized', 'try', 'do', 'else'})


def _lower_camel(name: str) -> str:
    return name[0].lower() + name[1:] if name else name


def _simple_type(t: str) -> str:
    t = re.sub(r'<.*', '', t).strip()
    return t.rsplit('.', 1)[-1]


def parse_java_classes(file_path: str) -> list[JavaClass]:
    """Java 파일의 최상위 클래스/인터페이스를 필드·메서드 본문과 함께 파싱합니다."""
    try:
        src = mask_comments(read_file_safe(file_path))
    except Exception:
        return []
    masked = mask_strings(src)
    pkg_m = _PACKAGE_RE.search(src)
    package = pkg_m.group(1) if pkg_m else ''

    classes: list[JavaClass] = []
    pos = 0
    while True:
        m = _TYPE_DECL_RE.search(masked, pos)
        if not m:
            break
        open_pos = m.end() - 1
        close_pos = match_brace(masked, open_pos)
        ann_text = src[m.start(1):m.end(1)]
        annotations, bean_name = [], ''
        for am in _ANN_RE.finditer(ann_text):
            annotations.append(am.group(1))
            if am.group(1) in ('Service', 'Repository', 'Component', 'Controller', 'RestController') and am.group(2):
                bean_name = am.group(2)
        name = m.group(3)
        impls = [_simple_type(x) for x in (m.group(5) or '').split(',') if x.strip()]
        if m.group(2) == 'interface':
            impls = [_simple_type(x) for x in (m.group(4) or '').split(',') if x.strip()]
        cls = JavaClass(
            name=name, package=package, file_path=file_path,
            is_interface=m.group(2) == 'interface',
            annotations=annotations, bean_name=bean_name or _lower_camel(name),
            implements=impls,
        )
        _parse_members(src, masked, open_pos, close_pos, cls)
        classes.append(cls)
        pos = close_pos + 1
    return classes


def _parse_members(src: str, masked: str, open_pos: int, close_pos: int, cls: JavaClass) -> None:
    """클래스 본문(깊이 1)에서 필드와 메서드를 추출합니다."""
    seg_start = open_pos + 1
    i = open_pos + 1
    while i < close_pos:
        c = masked[i]
        if c == ';':
            stmt = src[seg_start:i + 1]
            fm = _FIELD_RE.search(stmt.strip())
            if fm and '(' not in stmt.split('=')[0]:
                ftype = _simple_type(fm.group(1))
                rn = _RESOURCE_NAME_RE.search(stmt)
                cls.fields[fm.group(2)] = ftype
                if rn:
                    cls.fields['@bean:' + fm.group(2)] = rn.group(1)
            seg_start = i + 1
        elif c == '{':
            end = match_brace(masked, i)
            head = re.sub(r'@\w+(?:\s*\([^)]*\))?', ' ', src[seg_start:i]).strip()
            hm = _METHOD_HEAD_RE.search(head)
            if hm and hm.group(1) not in _NOT_METHODS and not re.search(r'\b(class|interface|enum)\b', head):
                name = hm.group(1)
                if name not in cls.methods:   # 오버로드는 첫 번째만
                    cls.methods[name] = JavaMethod(
                        name=name,
                        body=src[i:end + 1],
                        line_no=src[:i].count('\n') + 1,
                    )
            i = end
            seg_start = end + 1
        elif c == '}':
            seg_start = i + 1
        i += 1


# ── 호출 추적기 ────────────────────────────────────────────────────────────────

_CALL_RE = re.compile(r'(?<![\w.])(?:this\s*\.\s*)?(\w+)\s*\.\s*(\w+)\s*\(')
_SELF_CALL_RE = re.compile(r'(?<![\w.])(\w+)\s*\(')
_LOCAL_VAR_RE = re.compile(r'\b([A-Z]\w*)(?:\s*<[^;=(){}]*>)?\s+(\w+)\s*[=;]')
# sqlSession.selectList("ns.id") / getSqlMapClientTemplate().queryForList("id") / list("id") (Egov)
_SQL_ID_CALL_RE = re.compile(
    r'\b(selectList|selectOne|selectMap|selectCursor|insert|update|delete|'
    r'queryForList|queryForObject|queryForMap|list|select|selectByPk)\s*\(\s*"([\w.\-]+)"'
)
_SERVER_DS_RE = re.compile(r'"(g?ds_\w+)"')


class JavaCallTracer:
    """프로젝트 전체 Java 클래스 인덱스를 만들고 메서드 호출을 SQL 까지 따라갑니다."""

    MAX_DEPTH = 8

    def __init__(self, java_files: list[str], mybatis_index: dict | None = None):
        self.classes: dict[str, JavaClass] = {}
        self.by_bean: dict[str, JavaClass] = {}
        for fp in java_files:
            for cls in parse_java_classes(fp):
                self.classes.setdefault(cls.name, cls)
                if not cls.is_interface:
                    self.by_bean.setdefault(cls.bean_name, cls)
        self.mybatis_index = mybatis_index or {}

    # ── 대상 클래스 해석 ──────────────────────────────────────────────────────
    def resolve_type(self, type_name: str, field_name: str = '', bean_hint: str = '') -> JavaClass | None:
        """필드 타입(인터페이스일 수 있음)을 실제 구현 클래스로 해석합니다."""
        if bean_hint and bean_hint in self.by_bean:
            return self.by_bean[bean_hint]
        cls = self.classes.get(type_name)
        if cls is not None and not cls.is_interface:
            return cls
        impls = [c for c in self.classes.values() if not c.is_interface and type_name in c.implements]
        if len(impls) == 1:
            return impls[0]
        for c in impls:   # 구현체가 여럿이면 필드명과 같은 빈 이름 우선
            if field_name and c.bean_name == field_name:
                return c
        if impls:
            return impls[0]
        if field_name in self.by_bean:
            return self.by_bean[field_name]
        return self.classes.get(type_name + 'Impl') or cls

    def find_method(self, class_name: str, method_name: str) -> tuple[JavaClass, JavaMethod] | None:
        cls = self.classes.get(class_name)
        if cls and method_name in cls.methods:
            return cls, cls.methods[method_name]
        return None

    # ── SQL ID 조회 ───────────────────────────────────────────────────────────
    def _lookup_sql(self, sql_id: str, call: str, file_path: str, line_no: int) -> dict:
        hits = self.mybatis_index.get(sql_id)
        if not hits and '.' in sql_id:
            hits = self.mybatis_index.get(sql_id.rsplit('.', 1)[-1])
        if hits:
            s = hits[0]
            return make_sql_entry(
                s.full_id, s.raw_sql, s.dml_type, s.tables, s.source_file, s.line_no,
                'MyBatis', call=call,
            )
        return make_sql_entry(sql_id, '', None, [], file_path, line_no, 'MyBatis', call=call, found=False)

    # ── 메서드 추적 ───────────────────────────────────────────────────────────
    def trace(self, class_name: str, method_name: str) -> dict | None:
        found = self.find_method(class_name, method_name)
        if not found:
            return None
        return self._trace(found[0], found[1], 0, set())

    def _trace(self, cls: JavaClass, method: JavaMethod, depth: int, visiting: set) -> dict:
        key = (cls.name, method.name)
        node = {
            'layer': cls.layer,
            'class_name': cls.name,
            'method': method.name,
            'file': cls.file_path,
            'line_no': method.line_no,
            'children': [],
            'sqls': [],
        }
        if key in visiting or depth > self.MAX_DEPTH:
            return node
        visiting = visiting | {key}
        body = method.body

        # 1) SQL ID 문자열 호출
        for m in _SQL_ID_CALL_RE.finditer(body):
            sql_id = m.group(2)
            if '.' not in sql_id and not self.mybatis_index.get(sql_id):
                continue   # list("abc") 처럼 SQL 이 아닌 호출 배제
            line = method.line_no + body[:m.start()].count('\n')
            node['sqls'].append(self._lookup_sql(sql_id, m.group(1), cls.file_path, line))

        # 2) 인라인 SQL
        node['sqls'].extend(inline_sql_entries(
            body, cls.file_path, method.line_no, f'{cls.name}.{method.name}',
        ))

        # 3) 다른 클래스 호출 (필드 / 지역변수 / static)
        local_types = {v: t for t, v in _LOCAL_VAR_RE.findall(body)}
        seen: set[tuple[str, str]] = set()
        for m in _CALL_RE.finditer(body):
            recv, meth = m.group(1), m.group(2)
            target: JavaClass | None = None
            if recv in cls.fields:
                target = self.resolve_type(cls.fields[recv], recv, cls.fields.get('@bean:' + recv, ''))
            elif recv in local_types and local_types[recv] in self.classes:
                target = self.resolve_type(local_types[recv], recv)
            elif recv in self.classes:
                target = self.classes[recv]     # static 호출
            if target is None or meth not in target.methods:
                continue
            if (target.name, meth) in seen:
                continue
            seen.add((target.name, meth))
            child = self._trace(target, target.methods[meth], depth + 1, visiting)
            if _has_sql(child) or child['layer'] in ('Service', 'DAO'):
                node['children'].append(child)

        # 4) 같은 클래스 내부 메서드 호출
        for m in _SELF_CALL_RE.finditer(body):
            meth = m.group(1)
            if meth == method.name or meth not in cls.methods or (cls.name, meth) in seen:
                continue
            if body[max(0, m.start() - 4):m.start()].rstrip().endswith('new'):
                continue
            seen.add((cls.name, meth))
            child = self._trace(cls, cls.methods[meth], depth + 1, visiting)
            if _has_sql(child):
                node['children'].append(child)
        return node

    def server_datasets(self, class_name: str, method_name: str) -> list[str]:
        """진입 메서드에서 주고받는 Dataset 이름("ds_xxx")을 추출합니다."""
        found = self.find_method(class_name, method_name)
        if not found:
            return []
        return sorted(set(_SERVER_DS_RE.findall(found[1].body)))


def _has_sql(node: dict) -> bool:
    return bool(node['sqls']) or any(_has_sql(c) for c in node['children'])


def flatten_sqls(node: dict, path: list[str] | None = None) -> list[dict]:
    """추적 트리의 SQL 을 호출 경로와 함께 평탄화합니다."""
    name = f"{node['class_name']}.{node['method']}" if node['method'] else node['class_name']
    path = (path or []) + [name]
    out = [{**s, 'path': path} for s in node['sqls']]
    for c in node['children']:
        out.extend(flatten_sqls(c, path))
    return out


# ── JSP 직접 호출 ──────────────────────────────────────────────────────────────

_SCRIPTLET_RE = re.compile(r'<%(?![@=-])(.*?)%>', re.DOTALL)


def trace_jsp(jsp_path: str) -> dict:
    """JSP 스크립틀릿 안의 인라인 SQL 을 추적 노드 형태로 반환합니다."""
    try:
        content = mask_comments(read_file_safe(jsp_path))
    except Exception:
        content = ''
    sqls: list[dict] = []
    for m in _SCRIPTLET_RE.finditer(content):
        base_line = content[:m.start(1)].count('\n') + 1
        sqls.extend(inline_sql_entries(m.group(1), jsp_path, base_line, os.path.basename(jsp_path)))
    return {
        'layer': 'JSP',
        'class_name': os.path.basename(jsp_path),
        'method': '',
        'file': jsp_path,
        'line_no': 1,
        'children': [],
        'sqls': sqls,
    }


def jsp_datasets(jsp_path: str) -> list[str]:
    try:
        return sorted(set(_SERVER_DS_RE.findall(read_file_safe(jsp_path))))
    except Exception:
        return []
