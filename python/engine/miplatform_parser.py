"""MiPlatform 화면 기준 분석기 — 메뉴 → 화면 → 이벤트 → 서비스 → SQL → 테이블 CRUD.

MiPlatform 3.x 클라이언트(Form XML + 스크립트, EUC-KR)와 Spring/JSP 서버를 연결합니다.

  클라이언트
    - TypeDefinition.xml 의 Prefix 로 "CUS::CUS0010.xml", "SVC::cus/x.do" 를 실제 경로/URL 로 해석
    - #include "LIB::comLib.js" 로 공통 라이브러리 함수를 불러와 래퍼 함수를 자동 인식
      (gfn_Transaction → Transaction, gfn_OpenMenu → gfn_GetMenuUrl → Open)
    - 컴포넌트 이벤트(OnClick 등) → 핸들러 → 내부 함수 호출을 따라가 Transaction / Open / Dialog 까지 경로 추적
    - "ds_list=ds_list:U" 형식 Dataset 매핑 해석 (:U = 변경분만 전송 → 저장 트랜잭션)
  메뉴
    - 라이브러리의 if (menuId == "M0101") return "CUS::CUS0010.xml"; 형식 함수
    - *.sql 의 INSERT INTO *MENU* VALUES (..., 'CUS::CUS0010.xml', ...)
  서버
    - *.do → Controller(@RequestMapping 클래스+메서드 결합) → JavaCallTracer 로 Service/DAO/SQL 추적
    - *.jsp → JSP 스크립틀릿 인라인 SQL
"""

from __future__ import annotations

import os
import re
from urllib.parse import urlparse

from .java_call_tracer import (
    JavaCallTracer, flatten_sqls, jsp_datasets, mask_comments, mask_strings,
    match_brace, trace_jsp,
)
from .sql_meta import merge_crud


# ── 파일 읽기 (클라이언트는 EUC-KR, 서버는 UTF-8 혼재) ──────────────────────────

_XML_ENC_RE = re.compile(rb'<\?xml[^>]*encoding\s*=\s*["\']([\w\-]+)["\']', re.IGNORECASE)


def read_text(file_path: str) -> str:
    """XML 선언 인코딩 → UTF-8 → CP949 순으로 디코딩합니다."""
    with open(file_path, 'rb') as f:
        raw = f.read()
    m = _XML_ENC_RE.search(raw[:200])
    if m:
        enc = m.group(1).decode('ascii').lower()
        if enc in ('euc-kr', 'euckr', 'ks_c_5601-1987', 'x-windows-949'):
            enc = 'cp949'
        try:
            return raw.decode(enc)
        except (UnicodeDecodeError, LookupError):
            pass
    try:
        return raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        return raw.decode('cp949', errors='replace')


# ── 파일 판별 ─────────────────────────────────────────────────────────────────

_FORM_DETECT_RE = re.compile(r'<Window\b[\s\S]*?<Form\b[^>]*\bId\s*=', re.IGNORECASE)
_TYPEDEF_DETECT_RE = re.compile(r'<TypeDefinition\b', re.IGNORECASE)


def is_miplatform_form(content: str) -> bool:
    return bool(_FORM_DETECT_RE.search(content[:8192]))


def is_typedefinition(content: str) -> bool:
    return bool(_TYPEDEF_DETECT_RE.search(content[:4096]))


def is_miplatform_file(content: str) -> bool:
    return is_miplatform_form(content) or is_typedefinition(content)


# ── TypeDefinition (Prefix) ──────────────────────────────────────────────────

_ITEM_RE = re.compile(r'<Item\b([^>]*)/?>', re.IGNORECASE)
_ATTR_RE = re.compile(r'([\w:]+)\s*=\s*"([^"]*)"')


def _attrs(text: str) -> dict[str, str]:
    return {k: v for k, v in _ATTR_RE.findall(text)}


def parse_typedefinition(file_path: str) -> dict[str, dict]:
    """{prefix_id: {type, url, dir}} — dir 은 Form/JS 의 실제 폴더 경로."""
    content = read_text(file_path)
    base_dir = os.path.dirname(file_path)
    prefixes: dict[str, dict] = {}
    for m in _ITEM_RE.finditer(content):
        a = _attrs(m.group(1))
        pid = a.get('Id') or a.get('id') or a.get('Prefix')
        if not pid:
            continue
        url = a.get('Url') or a.get('url') or ''
        entry = {'id': pid, 'type': a.get('Type') or a.get('type') or '', 'url': url, 'dir': ''}
        if url and not url.lower().startswith(('http://', 'https://')):
            entry['dir'] = os.path.normpath(os.path.join(base_dir, url))
        prefixes[pid] = entry
    return prefixes


# ── 스크립트 함수 파싱 ─────────────────────────────────────────────────────────

_FUNC_RE = re.compile(r'\bfunction\s+(\w+)\s*\(([^)]*)\)\s*\{')
_INCLUDE_RE = re.compile(r'#include\s+"([^"]+)"')
_CALL_SITE_RE = re.compile(r'(?<![\w.$])([A-Za-z_]\w*)\s*\(')
_VAR_ASSIGN_RE = re.compile(r'\bvar\s+(\w+)\s*=\s*')
_MENU_LOOKUP_RE = re.compile(r'if\s*\(\s*(\w+)\s*==\s*"([^"]+)"\s*\)\s*return\s+"([^"]+)"')
_JS_KEYWORDS = frozenset({
    'if', 'for', 'while', 'switch', 'return', 'function', 'catch', 'typeof', 'new', 'var',
})

# MiPlatform 기본 API — 래퍼를 거치든 직접 부르든 이 함수에 도달하면 이벤트로 기록
PRIMITIVES: dict[str, str] = {
    'Transaction': 'TRANSACTION',
    'Open': 'OPEN',
    'Dialog': 'DIALOG',
    'Go': 'OPEN',
}


class ScriptFunction:
    def __init__(self, name: str, params: list[str], body: str, masked: str, line_no: int, source: str):
        self.name = name
        self.params = params
        self.body = body          # 주석 제거, 문자열 유지
        self.masked = masked      # 문자열까지 공백 처리 (호출 위치 탐색용)
        self.line_no = line_no
        self.source = source      # 'form' | 라이브러리 파일 경로
        self.menu_map: dict[str, str] = {}
        for m in _MENU_LOOKUP_RE.finditer(body):
            if m.group(1) in params:
                self.menu_map[m.group(2)] = m.group(3)

    @property
    def is_menu_lookup(self) -> bool:
        return bool(self.menu_map)


def parse_script_functions(script: str, base_line: int, source: str) -> dict[str, ScriptFunction]:
    code = mask_comments(script)
    masked = mask_strings(code)
    funcs: dict[str, ScriptFunction] = {}
    for m in _FUNC_RE.finditer(masked):
        open_pos = m.end() - 1
        close_pos = match_brace(masked, open_pos)
        params = [p.strip() for p in code[m.start(2):m.end(2)].split(',') if p.strip()]
        funcs[m.group(1)] = ScriptFunction(
            name=m.group(1),
            params=params,
            body=code[open_pos + 1:close_pos],
            masked=masked[open_pos + 1:close_pos],
            line_no=base_line + code[:m.start()].count('\n'),
            source=source,
        )
    return funcs


def _split_args(text: str, masked: str, open_paren: int) -> tuple[list[str], int]:
    """text[open_paren] == '(' 에서 시작하는 인자 목록을 최상위 콤마로 나눕니다."""
    depth, start, args = 0, open_paren + 1, []
    for i in range(open_paren, len(masked)):
        c = masked[i]
        if c in '([{':
            depth += 1
        elif c in ')]}':
            depth -= 1
            if depth == 0:
                last = text[start:i].strip()
                if last or args:
                    args.append(last)
                return args, i
        elif c == ',' and depth == 1:
            args.append(text[start:i].strip())
            start = i + 1
    return args, len(masked)


# ── 표현식 평가 (문자열 연결 + 매개변수 바인딩) ──────────────────────────────────
# 값 = list[part], part = ('lit', 문자열) | ('dyn', 원문 표현식)

_STRING_TOKEN_RE = re.compile(r'^"((?:[^"\\]|\\.)*)"$|^\'((?:[^\'\\]|\\.)*)\'$')


def _split_plus(expr: str) -> list[str]:
    masked = mask_strings(expr)
    parts, depth, start = [], 0, 0
    for i, c in enumerate(masked):
        if c in '([{':
            depth += 1
        elif c in ')]}':
            depth -= 1
        elif c == '+' and depth == 0:
            parts.append(expr[start:i].strip())
            start = i + 1
    parts.append(expr[start:].strip())
    return [p for p in parts if p]


def value_text(value: list[tuple[str, str]]) -> str:
    return ''.join(v if k == 'lit' else '{' + v + '}' for k, v in value)


def is_literal(value: list[tuple[str, str]]) -> bool:
    return all(k == 'lit' for k, _ in value)


class Evaluator:
    """함수 본문을 따라가며 Transaction / Open / Dialog 호출을 인자 값과 함께 수집합니다."""

    MAX_DEPTH = 12

    def __init__(self, form_funcs: dict[str, ScriptFunction], lib_funcs: dict[str, ScriptFunction]):
        self.form_funcs = form_funcs
        self.lib_funcs = lib_funcs

    def lookup(self, name: str) -> ScriptFunction | None:
        return self.form_funcs.get(name) or self.lib_funcs.get(name)

    def eval_expr(self, expr: str, env: dict, menu_refs: list[str]) -> list[tuple[str, str]]:
        out: list[tuple[str, str]] = []
        for token in _split_plus(expr):
            sm = _STRING_TOKEN_RE.match(token)
            if sm:
                out.append(('lit', sm.group(1) if sm.group(1) is not None else sm.group(2)))
                continue
            if token in env:
                out.extend(env[token])
                continue
            cm = re.match(r'^(\w+)\s*\((.*)\)$', token, re.DOTALL)
            if cm:
                fn = self.lookup(cm.group(1))
                if fn is not None and fn.is_menu_lookup:
                    arg = self.eval_expr(cm.group(2), env, menu_refs)
                    key = value_text(arg)
                    if is_literal(arg):
                        menu_refs.append(key)
                        if key in fn.menu_map:
                            out.append(('lit', fn.menu_map[key]))
                            continue
                    out.append(('dyn', f'{cm.group(1)}({key})'))
                    continue
            out.append(('dyn', token))
        return out

    def walk(self, fn: ScriptFunction, env: dict, path: list[str], via: list[str], depth: int = 0) -> list[dict]:
        """fn 을 실행한다고 보고 도달하는 이벤트 목록을 반환합니다."""
        if depth > self.MAX_DEPTH or fn.name in path or fn.name in via:
            return []
        if fn.source == 'form':
            path = path + [fn.name]
        else:
            via = via + [fn.name]

        # var x = expr; 를 위치 순으로 기록 (호출 시점 이전 할당만 사용)
        assigns: list[tuple[int, str, str]] = []
        for m in _VAR_ASSIGN_RE.finditer(fn.masked):
            end = fn.masked.find(';', m.end())
            end = len(fn.masked) if end < 0 else end
            assigns.append((m.start(), m.group(1), fn.body[m.end():end].strip()))

        events: list[dict] = []
        for m in _CALL_SITE_RE.finditer(fn.masked):
            name = m.group(1)
            if name in _JS_KEYWORDS:
                continue
            if fn.masked[max(0, m.start() - 9):m.start()].rstrip().endswith('function'):
                continue
            kind = PRIMITIVES.get(name)
            target = None if kind else self.lookup(name)
            if not kind and target is None:
                continue
            if target is not None and target.is_menu_lookup:
                continue
            args, _ = _split_args(fn.body, fn.masked, m.end() - 1)
            local_env = dict(env)
            menu_refs: list[str] = []
            for pos, var, expr in assigns:
                if pos < m.start():
                    local_env[var] = self.eval_expr(expr, local_env, menu_refs)
            values = [self.eval_expr(a, local_env, menu_refs) for a in args]
            line = fn.line_no + fn.body[:m.start()].count('\n')
            if kind:
                events.append({
                    'kind': kind,
                    'args': values,
                    'path': path,
                    'via': via,
                    'menu_refs': menu_refs,
                    'line_no': line,
                })
            else:
                callee_env = {p: values[i] if i < len(values) else [('dyn', p)]
                              for i, p in enumerate(target.params)}
                for ev in self.walk(target, callee_env, path, via, depth + 1):
                    if menu_refs and not ev['menu_refs']:
                        ev = {**ev, 'menu_refs': menu_refs}
                    events.append(ev)
        return events


# ── Dataset 매핑 ──────────────────────────────────────────────────────────────

def parse_ds_mapping(text: str, direction: str) -> list[dict]:
    """"ds_a=ds_b:U ds_c=ds_d" → [{client, server, updated_only}].

    inDatasets  : 서버DS=클라이언트DS(:U)
    outDatasets : 클라이언트DS=서버DS
    """
    result = []
    for tok in text.split():
        if '=' not in tok:
            continue
        left, right = tok.split('=', 1)
        updated_only = bool(re.search(r':U$', right, re.IGNORECASE))
        right = re.sub(r':\w+$', '', right)
        if direction == 'in':
            result.append({'server': left, 'client': right, 'updated_only': updated_only})
        else:
            result.append({'client': left, 'server': right, 'updated_only': False})
    return result


_ARG_NAME_RE = re.compile(r'(\w+)\s*=')


def arg_names(value: list[tuple[str, str]]) -> list[str]:
    """"pCustId=" + quote(x) + " pCustNm=" + ... → ['pCustId', 'pCustNm']."""
    names: list[str] = []
    for k, v in value:
        if k == 'lit':
            for n in _ARG_NAME_RE.findall(v):
                if n not in names:
                    names.append(n)
    return names


# ── Form XML 파싱 ─────────────────────────────────────────────────────────────

_SCRIPT_RE = re.compile(r'<Script\b[^>]*>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*</Script>', re.IGNORECASE)
_TAG_RE = re.compile(r'<(\w+)\b([^<>]*?)/?>')
_DATASET_RE = re.compile(r'<Dataset\b([^>]*?)(?:/>|>([\s\S]*?)</Dataset>)', re.IGNORECASE)
_COLINFO_RE = re.compile(r'<colinfo\b([^>]*)/?>', re.IGNORECASE)
_GRID_RE = re.compile(r'<Grid\b([^>]*)>([\s\S]*?)</Grid>', re.IGNORECASE)
_HEAD_CELL_RE = re.compile(r'<head>([\s\S]*?)</head>', re.IGNORECASE)
_LABEL_ATTRS = ('Text', 'Title', 'Value')


def parse_form(file_path: str) -> dict | None:
    content = read_text(file_path)
    if not is_miplatform_form(content):
        return None

    script_m = _SCRIPT_RE.search(content)
    script = script_m.group(1) if script_m else ''
    script_line = content[:script_m.start(1)].count('\n') + 1 if script_m else 0
    layout = content[:script_m.start()] if script_m else content

    form_attrs: dict[str, str] = {}
    datasets: list[dict] = []
    components: list[dict] = []
    events: list[dict] = []

    for m in _DATASET_RE.finditer(layout):
        a = _attrs(m.group(1))
        cols = []
        for cm in _COLINFO_RE.finditer(m.group(2) or ''):
            ca = _attrs(cm.group(1))
            cols.append({'id': ca.get('id', ''), 'type': ca.get('type', ''), 'size': ca.get('size', '')})
        datasets.append({'id': a.get('Id', ''), 'columns': cols})

    grid_heads: dict[str, list[str]] = {}
    for gm in _GRID_RE.finditer(layout):
        gid = _attrs(gm.group(1)).get('Id', '')
        hm = _HEAD_CELL_RE.search(gm.group(2))
        if gid and hm:
            grid_heads[gid] = re.findall(r'\btext="([^"]*)"', hm.group(1))

    for m in _TAG_RE.finditer(layout):
        tag, a = m.group(1), _attrs(m.group(2))
        line = layout[:m.start()].count('\n') + 1
        if tag == 'Form':
            form_attrs = a
        comp_id = a.get('Id', '')
        if not comp_id and tag != 'Form':
            continue
        for k, v in a.items():
            if k.startswith('On') and v:
                events.append({
                    'comp_id': comp_id, 'comp_type': tag, 'event': k, 'handler': v, 'line_no': line,
                })
        if tag in ('Form', 'Dataset', 'colinfo', 'record', 'cell', 'col', 'format'):
            continue
        components.append({
            'comp_type': tag,
            'comp_id': comp_id,
            'label': next((a[x] for x in _LABEL_ATTRS if a.get(x)), ''),
            'bind_dataset': a.get('BindDataset', '') or a.get('InnerDataset', ''),
            'grid_headers': grid_heads.get(comp_id, []),
            'line_no': line,
        })

    return {
        'file_path': file_path,
        'file_name': os.path.basename(file_path),
        'screen_id': form_attrs.get('Id', os.path.splitext(os.path.basename(file_path))[0]),
        'title': form_attrs.get('Title', ''),
        'datasets': datasets,
        'components': components,
        'event_bindings': events,
        'includes': _INCLUDE_RE.findall(script),
        'script': script,
        'script_line': script_line,
    }


# ── 메뉴 (SQL INSERT 문) ──────────────────────────────────────────────────────

_MENU_INSERT_RE = re.compile(
    r'INSERT\s+INTO\s+([\w.]*MENU\w*)\s*(?:\(([^)]*)\))?\s*VALUES\s*\(([^;]*?)\)\s*;',
    re.IGNORECASE,
)
_SCREEN_URL_RE = re.compile(r'^\w+::[\w/.\-]+$')


def _split_sql_values(text: str) -> list[str | None]:
    values: list[str | None] = []
    for m in re.finditer(r"'((?:[^']|'')*)'|([^,\s][^,]*)", text):
        if m.group(1) is not None:
            values.append(m.group(1).replace("''", "'"))
        else:
            v = m.group(2).strip()
            values.append(None if v.upper() == 'NULL' else v)
    return values


def parse_menu_sql(file_path: str) -> list[dict]:
    try:
        content = read_text(file_path)
    except Exception:
        return []
    menus = []
    for m in _MENU_INSERT_RE.finditer(content):
        values = _split_sql_values(m.group(3))
        url = next((v for v in values if v and _SCREEN_URL_RE.match(v)), None)
        if not url:
            continue
        cols = [c.strip().upper() for c in (m.group(2) or '').split(',') if c.strip()]
        id_idx, nm_idx = 0, 1
        if cols and len(cols) == len(values):
            id_idx = next((i for i, c in enumerate(cols) if re.search(r'MENU_?ID$', c)), 0)
            nm_idx = next((i for i, c in enumerate(cols) if re.search(r'(NM|NAME)$', c)), 1)
        menus.append({
            'menu_id': values[id_idx] or '',
            'menu_name': values[nm_idx] or '' if nm_idx < len(values) else '',
            'screen_url': url,
            'source': file_path,
        })
    return menus


# ── 전체 분석 ─────────────────────────────────────────────────────────────────

def _norm(p: str) -> str:
    return os.path.normcase(os.path.normpath(p))


class MiPlatformAnalyzer:
    def __init__(
        self,
        source_dir: str,
        xml_files: list[str],
        js_files: list[str],
        sql_files: list[str],
        java_files: list[str],
        jsp_files: list[str],
        controller_results: list,
        mybatis_index: dict,
    ):
        self.source_dir = source_dir
        self.java_files = java_files
        self.jsp_files = jsp_files
        self.controllers = controller_results
        self.mybatis_index = mybatis_index

        self.typedefs: list[tuple[str, dict]] = []   # (TypeDefinition 폴더, prefixes)
        self.form_files: list[str] = []
        for fp in xml_files:
            try:
                head = read_text(fp)[:8192]
            except Exception:
                continue
            if is_typedefinition(head):
                self.typedefs.append((os.path.dirname(fp), parse_typedefinition(fp)))
            elif is_miplatform_form(head):
                self.form_files.append(fp)
        self.js_files = js_files
        self.sql_files = sql_files
        self._lib_cache: dict[str, dict[str, ScriptFunction]] = {}
        self._tracer: JavaCallTracer | None = None
        self.unresolved: list[dict] = []

    # ── Prefix 해석 ───────────────────────────────────────────────────────────
    def prefixes_for(self, file_path: str) -> dict[str, dict]:
        """파일과 가장 가까운 상위 폴더의 TypeDefinition Prefix 를 반환합니다."""
        best, best_len = {}, -1
        fp = _norm(file_path)
        for d, prefixes in self.typedefs:
            nd = _norm(d)
            if fp.startswith(nd + os.sep) and len(nd) > best_len:
                best, best_len = prefixes, len(nd)
        if best_len < 0 and self.typedefs:
            best = self.typedefs[0][1]
        return best

    def screen_url_of(self, file_path: str) -> str:
        prefixes = self.prefixes_for(file_path)
        fp = _norm(file_path)
        for pid, p in prefixes.items():
            if p['dir'] and fp.startswith(_norm(p['dir']) + os.sep):
                rel = os.path.relpath(file_path, p['dir']).replace('\\', '/')
                return f'{pid}::{rel}'
        parent = os.path.basename(os.path.dirname(file_path))
        return f'{parent}::{os.path.basename(file_path)}'

    def resolve_prefixed_path(self, url: str, from_file: str) -> str | None:
        """"LIB::comLib.js" / "CUS::CUSP010.xml" → 실제 파일 경로."""
        if '::' not in url:
            cand = os.path.normpath(os.path.join(os.path.dirname(from_file), url))
            return cand if os.path.isfile(cand) else None
        pid, rel = url.split('::', 1)
        p = self.prefixes_for(from_file).get(pid)
        if p and p['dir']:
            cand = os.path.normpath(os.path.join(p['dir'], rel))
            if os.path.isfile(cand):
                return cand
        # Prefix 정의가 없으면 같은 이름의 폴더에서 찾음
        target = _norm(os.path.join(pid, rel))
        for fp in self.form_files + self.js_files:
            if _norm(fp).endswith(os.sep + target):
                return fp
        return None

    def resolve_service_url(self, url: str, from_file: str) -> tuple[str, str]:
        """"SVC::cus/x.do" → (전체 URL, 서버 매칭용 경로 "/cus/x.do")."""
        if '::' in url:
            pid, rel = url.split('::', 1)
            p = self.prefixes_for(from_file).get(pid)
            base = p['url'] if p else ''
            full = (base.rstrip('/') + '/' + rel.lstrip('/')) if base else url
            return full, '/' + rel.lstrip('/')
        if url.lower().startswith(('http://', 'https://')):
            return url, urlparse(url).path or '/'
        return url, '/' + url.lstrip('/')

    # ── 라이브러리 함수 ───────────────────────────────────────────────────────
    def lib_functions(self, path: str) -> dict[str, ScriptFunction]:
        if path not in self._lib_cache:
            self._lib_cache[path] = {}
            try:
                text = read_text(path)
            except Exception:
                return {}
            funcs = parse_script_functions(text, 1, path)
            # 라이브러리 안의 #include 도 따라감
            for inc in _INCLUDE_RE.findall(text):
                inc_path = self.resolve_prefixed_path(inc, path)
                if inc_path and inc_path != path:
                    for k, v in self.lib_functions(inc_path).items():
                        funcs.setdefault(k, v)
            self._lib_cache[path] = funcs
        return self._lib_cache[path]

    @property
    def tracer(self) -> JavaCallTracer:
        if self._tracer is None:
            self._tracer = JavaCallTracer(self.java_files, self.mybatis_index)
        return self._tracer

    # ── 서버 추적 ─────────────────────────────────────────────────────────────
    def trace_server(self, path: str) -> dict:
        from .chain_builder import _normalize_url, _url_matches

        if path.lower().endswith('.jsp'):
            target = _norm(path.lstrip('/'))
            jsp = next((f for f in self.jsp_files if _norm(f).endswith(os.sep + target)), None)
            if jsp is None:
                return {'kind': 'UNRESOLVED', 'reason': 'JSP 파일을 찾지 못함'}
            node = trace_jsp(jsp)
            return {
                'kind': 'JSP',
                'entry': os.path.basename(jsp),
                'entry_file': jsp,
                'url_pattern': path,
                'server_datasets': jsp_datasets(jsp),
                'tree': node,
                'sqls': flatten_sqls(node),
            }

        methods = [cm for ctrl in self.controllers for cm in ctrl.methods]
        exact = [cm for cm in methods if _normalize_url(cm.url_pattern) == _normalize_url(path)]
        loose = [cm for cm in methods if cm not in exact and _url_matches(path, cm.url_pattern)]
        for cm in exact + loose:
            node = self.tracer.trace(cm.class_name, cm.method_name) or {
                'layer': 'Controller', 'class_name': cm.class_name, 'method': cm.method_name,
                'file': cm.source_file, 'line_no': cm.line_no, 'children': [], 'sqls': [],
            }
            return {
                'kind': 'CONTROLLER',
                'entry': f'{cm.class_name}.{cm.method_name}',
                'entry_file': cm.source_file,
                'url_pattern': cm.url_pattern,
                'server_datasets': self.tracer.server_datasets(cm.class_name, cm.method_name),
                'tree': node,
                'sqls': flatten_sqls(node),
            }
        return {'kind': 'UNRESOLVED', 'reason': '매핑된 Controller 없음'}

    # ── 화면 분석 ─────────────────────────────────────────────────────────────
    def analyze_screen(self, form: dict) -> dict:
        fp = form['file_path']
        lib_funcs: dict[str, ScriptFunction] = {}
        resolved_includes = []
        for inc in form['includes']:
            inc_path = self.resolve_prefixed_path(inc, fp)
            resolved_includes.append({'include': inc, 'file': inc_path or ''})
            if inc_path:
                for k, v in self.lib_functions(inc_path).items():
                    lib_funcs.setdefault(k, v)
            else:
                self.unresolved.append({'screen': form['screen_id'], 'type': 'INCLUDE', 'value': inc})

        form_funcs = parse_script_functions(form['script'], form['script_line'], 'form')
        ev = Evaluator(form_funcs, lib_funcs)

        transactions: dict[tuple[str, str], dict] = {}
        links: list[dict] = []

        def record(event: dict, trigger: dict | None) -> None:
            args = event['args']
            text = [value_text(a) for a in args]
            if event['kind'] == 'TRANSACTION':
                svc_id = text[0] if len(text) > 0 else ''
                url = text[1] if len(text) > 1 else ''
                key = (svc_id, url)
                tx = transactions.get(key)
                if tx is None:
                    in_ds = parse_ds_mapping(text[2] if len(text) > 2 else '', 'in')
                    tx = {
                        'svc_id': svc_id,
                        'url': url,
                        'url_resolved': len(args) > 1 and is_literal(args[1]),
                        'in_datasets': in_ds,
                        'out_datasets': parse_ds_mapping(text[3] if len(text) > 3 else '', 'out'),
                        'args': text[4] if len(text) > 4 else '',
                        'callback': text[5] if len(text) > 5 else '',
                        'is_save': any(d['updated_only'] for d in in_ds),
                        'via': event['via'],
                        'fn_name': event['path'][-1] if event['path'] else '',
                        'line_no': event['line_no'],
                        'triggers': [],
                    }
                    transactions[key] = tx
                if trigger:
                    tx['triggers'].append({**trigger, 'path': event['path']})
            else:
                url = text[0] if text else ''
                target_file = self.resolve_prefixed_path(url, fp) if url and is_literal(args[0]) else None
                key = (event['kind'], url, tuple(event['path'][:1]) if not trigger else (trigger['comp_id'], trigger['event']))
                for l in links:
                    if l['_key'] == key:
                        return
                links.append({
                    '_key': key,
                    'method': 'Dialog' if event['kind'] == 'DIALOG' else 'Open',
                    'target_url': url,
                    'target_file': target_file or '',
                    'menu_id': event['menu_refs'][0] if event['menu_refs'] else '',
                    'args': arg_names(args[1]) if len(args) > 1 else [],
                    'via': event['via'],
                    'fn_name': event['path'][-1] if event['path'] else '',
                    'path': event['path'],
                    'trigger': trigger,
                    'line_no': event['line_no'],
                })

        # 1) 이벤트 바인딩에서 시작하는 흐름
        reached: set[str] = set()
        for b in form['event_bindings']:
            fn = form_funcs.get(b['handler'])
            trigger = {'comp_id': b['comp_id'], 'comp_type': b['comp_type'], 'event': b['event'], 'handler': b['handler']}
            b['handler_found'] = fn is not None
            if fn is None:
                continue
            for e in ev.walk(fn, {p: [('dyn', p)] for p in fn.params}, [], []):
                reached.update(e['path'])
                record(e, trigger)

        # 2) 이벤트에서 도달하지 않는 함수(콜백 등)
        for name, fn in form_funcs.items():
            if name in reached:
                continue
            for e in ev.walk(fn, {p: [('dyn', p)] for p in fn.params}, [], []):
                record(e, None)

        # 3) 서버 추적
        crud: dict[str, str] = {}
        tx_list = list(transactions.values())
        for tx in tx_list:
            if tx['url_resolved']:
                full, path = self.resolve_service_url(tx['url'], fp)
                tx['full_url'] = full
                tx['server_path'] = path
                tx['server'] = self.trace_server(path)
            else:
                tx['full_url'] = tx['url']
                tx['server_path'] = ''
                tx['server'] = {'kind': 'UNRESOLVED', 'reason': 'URL 이 변수로 만들어짐 (정적 해석 불가)'}
            if tx['server']['kind'] == 'UNRESOLVED':
                self.unresolved.append({
                    'screen': form['screen_id'], 'type': 'TRANSACTION',
                    'value': tx['url'], 'reason': tx['server']['reason'],
                })
            tx_crud: dict[str, str] = {}
            for s in tx['server'].get('sqls', []):
                for t, ops in s['table_ops'].items():
                    tx_crud[t] = merge_crud(tx_crud.get(t, ''), ops)
            tx['crud'] = tx_crud
            for t, ops in tx_crud.items():
                crud[t] = merge_crud(crud.get(t, ''), ops)

        functions = []
        for name, fn in form_funcs.items():
            calls = sorted({m.group(1) for m in _CALL_SITE_RE.finditer(fn.masked)
                            if m.group(1) in form_funcs and m.group(1) != name})
            functions.append({'name': name, 'params': fn.params, 'line_no': fn.line_no, 'calls': calls})

        for l in links:
            l.pop('_key', None)

        return {
            'screen_id': form['screen_id'],
            'title': form['title'],
            'file_path': fp,
            'file_name': form['file_name'],
            'screen_url': self.screen_url_of(fp),
            'includes': resolved_includes,
            'datasets': form['datasets'],
            'components': form['components'],
            'event_bindings': form['event_bindings'],
            'functions': functions,
            'transactions': tx_list,
            'links': links,
            'crud': crud,
        }

    # ── 메뉴 수집 ─────────────────────────────────────────────────────────────
    def collect_menus(self) -> list[dict]:
        menus: dict[str, dict] = {}
        for fp in self.sql_files:
            for m in parse_menu_sql(fp):
                menus.setdefault(m['menu_id'], {**m, 'sources': []})['sources'].append(fp)
        lib_paths = set(self.js_files) | set(self._lib_cache.keys())
        for path in lib_paths:
            for fn in self.lib_functions(path).values():
                for menu_id, url in fn.menu_map.items():
                    entry = menus.setdefault(menu_id, {
                        'menu_id': menu_id, 'menu_name': '', 'screen_url': url, 'sources': [],
                    })
                    if not entry.get('screen_url'):
                        entry['screen_url'] = url
                    if path not in entry['sources']:
                        entry['sources'].append(path)
        for m in menus.values():
            m.pop('source', None)
        return sorted(menus.values(), key=lambda m: m['menu_id'])

    # ── 실행 ──────────────────────────────────────────────────────────────────
    def run(self) -> dict:
        screens = []
        for fp in self.form_files:
            form = parse_form(fp)
            if form:
                screens.append(self.analyze_screen(form))

        menus = self.collect_menus()
        url_to_menu = {_norm(m['screen_url']): m for m in menus if m.get('screen_url')}
        by_file = {_norm(s['file_path']): s for s in screens}
        for m in menus:
            m['file'] = ''
            for s in screens:
                if _norm(s['screen_url']) == _norm(m['screen_url']):
                    m['file'] = s['file_path']

        dialog_targets: set[str] = set()
        all_links = []
        for s in screens:
            menu = url_to_menu.get(_norm(s['screen_url']))
            s['menu_id'] = menu['menu_id'] if menu else ''
            s['menu_name'] = menu['menu_name'] if menu else ''
            for l in s['links']:
                target = by_file.get(_norm(l['target_file'])) if l['target_file'] else None
                l['target_screen'] = target['screen_id'] if target else ''
                if l['method'] == 'Dialog' and target:
                    dialog_targets.add(target['screen_id'])
                if not target:
                    self.unresolved.append({
                        'screen': s['screen_id'], 'type': 'LINK', 'value': l['target_url'] or l['menu_id'],
                        'reason': '대상 화면을 찾지 못함',
                    })
                all_links.append({'from_screen': s['screen_id'], **l})
        for s in screens:
            s['is_popup'] = s['screen_id'] in dialog_targets and not s['menu_id']

        tables = sorted({t for s in screens for t in s['crud']})
        matrix = [{
            'screen_id': s['screen_id'], 'title': s['title'], 'cells': s['crud'],
        } for s in sorted(screens, key=lambda x: x['screen_id'])]

        prefixes = []
        for d, ps in self.typedefs:
            for p in ps.values():
                prefixes.append({**p, 'typedef_dir': d})

        return {
            'prefixes': prefixes,
            'menus': menus,
            'screens': sorted(screens, key=lambda x: (x['menu_id'] == '', x['menu_id'], x['screen_id'])),
            'links': all_links,
            'crud_matrix': {'tables': tables, 'rows': matrix},
            'unresolved': self.unresolved,
            'summary': {
                'screens': len(screens),
                'menus': len(menus),
                'transactions': sum(len(s['transactions']) for s in screens),
                'traced_transactions': sum(
                    1 for s in screens for t in s['transactions'] if t['server']['kind'] != 'UNRESOLVED'
                ),
                'links': len(all_links),
                'tables': len(tables),
            },
        }


def analyze_miplatform(**kwargs) -> dict | None:
    """MiPlatform 화면이 없으면 None 을 반환합니다."""
    analyzer = MiPlatformAnalyzer(**kwargs)
    if not analyzer.form_files:
        return None
    return analyzer.run()
