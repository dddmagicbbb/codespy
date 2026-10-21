"""WebSquare XML UI 파서 — URL 추출 + 화면 구조 분석.

WebSquare 5.x / 6.x XML 파일에서 서버 호출 URL을 추출하고
화면 정의 정보(DataList, 컴포넌트, 이벤트 흐름)를 분석합니다.

URL 추출 지원 패턴:
  1. <xf:submission action="...">  (WebSquare XForms 표준)
  2. w2.Ajax.call(url, ...)
  3. w2.Form.submit(formId, url, ...)
  4. w2.DataList.load(dlId, url, ...)
  5. w2.exec(url, ...)
  6. service="..." 속성
  7. url="..." 속성
  8. scwin.comm.*("/url", ...) / w2.comm.*("/url", ...)
"""

from __future__ import annotations

import os
import re
import xml.etree.ElementTree as ET
from urllib.parse import urlparse
from typing import NamedTuple

from .utils import read_file_safe


# ── URL 추출 결과 ──────────────────────────────────────────────────────────────

class WebSquareUrlResult(NamedTuple):
    file_path: str
    url: str
    source_type: str   # WEBSQUARE_SUBMISSION | WEBSQUARE_AJAX | ...
    http_method: str   # GET | POST | UNKNOWN
    line_no: int


# ── 탐지 패턴 ─────────────────────────────────────────────────────────────────

_WEBSQUARE_DETECT_RE = re.compile(
    r'xmlns:w2\s*=|<w2[:\.]|w2\.Ajax\.|w2\.Form\.|w2\.DataList\.|WebSquare\s*[=({]'
    r'|scwin\.\w+\s*[=(]|xmlns:xf\s*=|<xf:|w2\.comm\.'
    r'|\$p\.executeSubmission'                          # WebSquare 5.x JS API
    r'|inswave\.com/websquare|insuwave\.com/websquare', # namespace 변형
    re.IGNORECASE,
)

# 정적 리소스 확장자
_STATIC_EXT_RE = re.compile(
    r'\.(css|js|png|gif|jpg|jpeg|ico|svg|woff|ttf|eot|map|html?|xml)$',
    re.IGNORECASE,
)

# (compiled_pattern, source_type, http_method)
_URL_PATTERNS: list[tuple[re.Pattern, str, str]] = [
    # <submission action="/url"> — 기본 네임스페이스 WebSquare (xf: 접두사 없음)
    (
        re.compile(r'<submission\b[^>]*?\baction=["\']([^"\']+)["\']', re.IGNORECASE | re.DOTALL),
        'WEBSQUARE_SUBMISSION', 'POST',
    ),
    # xf:submission action="/url" — WebSquare XForms 표준 (most common)
    (
        re.compile(r'<xf:submission\b[^>]*?\baction=["\']([^"\']+)["\']', re.IGNORECASE | re.DOTALL),
        'WEBSQUARE_SUBMISSION', 'POST',
    ),
    # w2.Ajax.call("/url", params, callback)
    (
        re.compile(r'w2\.Ajax\.call\s*\(\s*["\']([^"\'?\s]+)["\']', re.IGNORECASE),
        'WEBSQUARE_AJAX', 'POST',
    ),
    # w2.exec("/url", ...)
    (
        re.compile(r'w2\.exec\s*\(\s*["\']([^"\'?\s]+)["\']', re.IGNORECASE),
        'WEBSQUARE_EXEC', 'POST',
    ),
    # w2.Form.submit(formId, "/url")
    (
        re.compile(
            r'w2\.Form\.submit\s*\(\s*(?:["\'][^"\']*["\']|[^,]+)\s*,\s*["\']([^"\'?\s]+)["\']',
            re.IGNORECASE,
        ),
        'WEBSQUARE_FORM', 'POST',
    ),
    # w2.DataList.load(dlId, "/url")
    (
        re.compile(
            r'w2\.DataList\.load\s*\(\s*(?:["\'][^"\']*["\']|[^,]+)\s*,\s*["\']([^"\'?\s]+)["\']',
            re.IGNORECASE,
        ),
        'WEBSQUARE_DATA', 'GET',
    ),
    # service="/url"
    (
        re.compile(r'\bservice\s*=\s*["\']([^"\'?\s]+)["\']', re.IGNORECASE),
        'WEBSQUARE_SERVICE', 'POST',
    ),
    # url="/url"
    (
        re.compile(r'\burl\s*=\s*["\']([^"\'?\s]+)["\']', re.IGNORECASE),
        'WEBSQUARE_URL', 'GET',
    ),
    # scwin.comm.*("/url") / w2.comm.*("/url")
    (
        re.compile(r'(?:scwin|w2)\.comm\.\w+\s*\(\s*["\']([^"\'?\s]+)["\']', re.IGNORECASE),
        'WEBSQUARE_AJAX', 'POST',
    ),
    # scwin.*Data("/url") — custom layer
    (
        re.compile(r'scwin\.\w+\s*\(\s*["\']([^"\'?\s]+)["\']', re.IGNORECASE),
        'WEBSQUARE_AJAX', 'POST',
    ),
]

# 절대 URL에서 경로만 추출하는 패턴 (제외하지 않고 정규화)
_SKIP_NONURL = ('javascript:', 'mailto:', '#', '//')


def _normalize_url(raw: str) -> str | None:
    """절대 URL을 경로로 정규화. 유효하지 않은 URL은 None 반환."""
    url = raw.strip()
    if not url:
        return None
    if any(url.startswith(p) for p in _SKIP_NONURL):
        return None
    # 절대 URL (http:// / https://) → 경로만 추출
    if url.startswith(('http://', 'https://')):
        path = urlparse(url).path
        if not path or path == '/':
            return None
        url = path
    # 정적 리소스 제외
    if _STATIC_EXT_RE.search(url):
        return None
    return url


def is_websquare_file(content: str) -> bool:
    """WebSquare XML 파일인지 판별합니다."""
    return bool(_WEBSQUARE_DETECT_RE.search(content))


def parse_websquare_file(file_path: str) -> list[WebSquareUrlResult]:
    """단일 WebSquare XML 파일에서 서버 호출 URL을 추출합니다."""
    try:
        content = read_file_safe(file_path)
    except Exception:
        return []

    if not is_websquare_file(content):
        return []

    results: list[WebSquareUrlResult] = []
    seen: set[tuple[str, str]] = set()

    for pattern, source_type, http_method in _URL_PATTERNS:
        for m in pattern.finditer(content):
            url = _normalize_url(m.group(1))
            if url is None:
                continue
            key = (url, source_type)
            if key in seen:
                continue
            seen.add(key)
            line_no = content[:m.start()].count('\n') + 1
            results.append(WebSquareUrlResult(
                file_path=file_path,
                url=url,
                source_type=source_type,
                http_method=http_method,
                line_no=line_no,
            ))

    return results


def parse_websquare_files(file_paths: list[str]) -> list[WebSquareUrlResult]:
    """여러 XML 파일을 검사해 WebSquare 파일에서 URL을 추출합니다."""
    results: list[WebSquareUrlResult] = []
    for fp in file_paths:
        try:
            results.extend(parse_websquare_file(fp))
        except Exception:
            pass
    return results


# ── 화면 구조 분석 ─────────────────────────────────────────────────────────────
# XML 네임스페이스
_NS_W2   = 'http://www.inswave.com/websquare'
_NS_XF   = 'http://www.w3.org/2002/xforms'
_NS_EV   = 'http://www.w3.org/2001/xml-events'
_NS_HTML = 'http://www.w3.org/1999/xhtml'

# 네임스페이스 선언 보완 — ev: / xf: / w2: 접두사가 있으나 선언 누락된 경우
_NS_INJECT: list[tuple[str, str, str]] = [
    ('ev:', 'xmlns:ev', 'http://www.w3.org/2001/xml-events'),
    ('xf:', 'xmlns:xf', 'http://www.w3.org/2002/xforms'),
    ('w2:', 'xmlns:w2', 'http://www.inswave.com/websquare'),
]

def _fix_xml_namespaces(content: str) -> str:
    """루트 요소에 누락된 네임스페이스 선언을 추가해 ET 파싱 오류를 방지합니다."""
    additions = []
    for prefix, attr, uri in _NS_INJECT:
        if prefix in content and attr not in content:
            additions.append(f'{attr}="{uri}"')
    if not additions:
        return content
    return re.sub(
        r'(<\w[^>]*?)(\s*/?>)',
        lambda m: m.group(1) + ' ' + ' '.join(additions) + m.group(2),
        content, count=1,
    )


def _local(tag: str) -> str:
    """ElementTree 태그에서 네임스페이스를 제거한 로컬 이름을 반환합니다."""
    return tag.split('}', 1)[-1] if '}' in tag else tag


def _iter_local(node, *local_names: str):
    """주어진 로컬 이름(네임스페이스 무관)에 해당하는 모든 자손 요소를 반환합니다."""
    lset = set(local_names)
    for el in node.iter():
        if _local(el.tag) in lset:
            yield el


def _child_local(parent, local_name: str):
    """직계 자식 중 로컬 이름이 일치하는 첫 번째 요소를 반환합니다."""
    for child in parent:
        if _local(child.tag) == local_name:
            return child
    return None


def _tag(ns: str, local: str) -> str:
    return f'{{{ns}}}{local}'


# JavaScript: $w.executeSubmission / $p.executeSubmission("submissionId") 추출
_EXEC_SUB_RE = re.compile(r'(?:\$w|\$p)\.executeSubmission\s*\(\s*["\']([^"\']+)["\']')
# JavaScript: 함수 정의 scwin.fnName = function(...) { body }
_FUNC_DEF_RE = re.compile(
    r'scwin\.(\w+)\s*=\s*function\s*\([^)]*\)\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}',
    re.DOTALL,
)
# JavaScript CDATA 추출
_SCRIPT_CDATA_RE = re.compile(
    r'<script[^>]*>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*</script>',
    re.IGNORECASE,
)


def parse_websquare_screen(file_path: str) -> dict | None:
    """WebSquare XML 파일을 파싱해 화면 구조 정보를 반환합니다.

    반환 dict 구조:
    {
      file_path: str,
      file_name: str,
      screen_type: str,           # DEFAULT | POPUP | ...
      submissions: [              # xf:submission 목록
        {sub_id, action_url, method, ref_data, target_data}
      ],
      data_lists: [               # w2:dataList 목록
        {id, columns: [{id, name, data_type}]}
      ],
      components: [               # 버튼, 그리드 등 주요 컴포넌트
        {comp_type, comp_id, label, data_list, on_click}
      ],
      event_handlers: [           # JavaScript 함수 목록
        {fn_name, submission_calls: [str], raw_code}
      ],
      event_flows: [              # 버튼→함수→submission→URL 연결
        {trigger_id, trigger_label, fn_name, submission_id, url, method}
      ],
    }
    """
    try:
        content = read_file_safe(file_path)
    except Exception:
        return None

    if not is_websquare_file(content):
        return None

    file_name = os.path.basename(file_path)

    # ── XML 파싱 ──────────────────────────────────────────────────────────────
    # 누락된 네임스페이스 선언을 보완한 뒤 파싱 시도
    try:
        root = ET.fromstring(_fix_xml_namespaces(content))
    except ET.ParseError:
        try:
            root = ET.fromstring(content)
        except ET.ParseError:
            root = None

    screen_type  = 'DEFAULT'
    screen_title = ''
    submissions: list[dict] = []
    data_lists:  list[dict] = []
    components:  list[dict] = []

    # Regex 폴백으로 title 추출 (ET 파싱 성공 여부 무관)
    _title_re = re.compile(r'<title[^>]*>(.*?)</title>', re.IGNORECASE | re.DOTALL)
    tm = _title_re.search(content)
    if tm:
        screen_title = tm.group(1).strip()

    if root is not None:
        # screen type (네임스페이스 무관)
        for el in _iter_local(root, 'type'):
            if el.text:
                screen_type = el.text.strip()
            break

        # screen title (ET로 재확인, 값이 없으면 regex 결과 유지)
        for el in _iter_local(root, 'title'):
            if el.text and el.text.strip():
                screen_title = el.text.strip()
            break

        # submission (xf:submission 또는 기본 네임스페이스 <submission>)
        for sub in _iter_local(root, 'submission'):
            raw_action = sub.get('action', '')
            action_url = _normalize_url(raw_action) or raw_action
            method = sub.get('method', 'post').upper()
            submissions.append({
                'sub_id':      sub.get('id', ''),
                'action_url':  action_url,
                'method':      method,
                'ref_data':    sub.get('ref', ''),
                'target_data': sub.get('target', ''),
            })

        # dataList (w2:dataList 또는 기본 네임스페이스)
        for dl in _iter_local(root, 'dataList'):
            dl_id = dl.get('id', '')
            if not dl_id:
                continue
            columns: list[dict] = []
            col_info = _child_local(dl, 'columnInfo')
            if col_info is not None:
                for col in col_info:
                    if _local(col.tag) == 'column':
                        c_id   = col.get('id', '')
                        c_name = col.get('name', '')
                        c_type = col.get('dataType', 'text')
                        if c_id:
                            columns.append({'id': c_id, 'name': c_name, 'data_type': c_type})
            data_lists.append({'id': dl_id, 'columns': columns})

        # trigger (xf:trigger 또는 기본 네임스페이스 <trigger>) — 버튼
        for trig in _iter_local(root, 'trigger'):
            t_id = trig.get('id', '')
            if not t_id:
                continue
            # ev:onclick 속성 — 네임스페이스 확장 또는 접두사 축약 두 형태 모두 시도
            on_click = (
                trig.get(f'{_tag(_NS_EV, "onclick")}', '')
                or trig.get('onclick', '')
            )
            # label: 속성 우선, 없으면 자식 요소 텍스트
            label = trig.get('label', '')
            if not label:
                label_el = _child_local(trig, 'label')
                if label_el is not None:
                    label = (label_el.text or '').strip()
            components.append({
                'comp_type': 'button',
                'comp_id':   t_id,
                'label':     label,
                'data_list': '',
                'on_click':  on_click,
            })

        # gridView / grid (w2:gridView 또는 기본 네임스페이스 <grid>)
        for gv in _iter_local(root, 'gridView', 'grid'):
            gv_id = gv.get('id', '')
            if not gv_id:
                continue
            # dataList 속성: "data:emp_userInfo" → "emp_userInfo"
            dl_ref = gv.get('dataList', '').replace('data:', '').split(',')[0].strip()
            # caption (네임스페이스 무관)
            cap = next(_iter_local(gv, 'caption'), None)
            cap_text = (cap.get('value', '') if cap is not None else '')
            # grid 컬럼 헤더 수집 (네임스페이스 무관)
            headers: list[str] = []
            for col in _iter_local(gv, 'column'):
                val = (col.get('value', '') or col.get('label', '')).strip()
                if val:
                    headers.append(val)
            components.append({
                'comp_type':    'gridView',
                'comp_id':      gv_id,
                'label':        cap_text,
                'data_list':    dl_ref,
                'on_click':     '',
                'grid_headers': headers,
            })

    # ── JavaScript 이벤트 핸들러 파싱 ─────────────────────────────────────────
    # CDATA 블록에서 스크립트 내용 추출
    script_content = '\n'.join(
        m.group(1) for m in _SCRIPT_CDATA_RE.finditer(content) if m.group(1).strip()
    )

    event_handlers: list[dict] = []
    if script_content:
        for m in _FUNC_DEF_RE.finditer(script_content):
            fn_short = m.group(1)
            fn_name  = f'scwin.{fn_short}'
            fn_body  = m.group(2).strip()
            sub_calls = _EXEC_SUB_RE.findall(fn_body)
            # onpageload / onpageunload는 submission 호출 없으면 제외
            if fn_short in ('onpageload', 'onpageunload') and not sub_calls:
                continue
            event_handlers.append({
                'fn_name':          fn_name,
                'submission_calls': sub_calls,
                'raw_code':         fn_body,
            })

    # ── 이벤트 흐름 연결 ──────────────────────────────────────────────────────
    sub_map = {s['sub_id']: s for s in submissions}
    fn_map  = {h['fn_name']: h for h in event_handlers}

    event_flows: list[dict] = []
    for comp in components:
        if comp['comp_type'] != 'button' or not comp.get('on_click'):
            continue
        fn_name = comp['on_click']
        handler = fn_map.get(fn_name)
        if handler:
            for sub_id in handler['submission_calls']:
                sub = sub_map.get(sub_id)
                if sub:
                    event_flows.append({
                        'trigger_id':    comp['comp_id'],
                        'trigger_label': comp['label'],
                        'fn_name':       fn_name,
                        'submission_id': sub_id,
                        'url':           sub['action_url'],
                        'method':        sub['method'],
                    })
        else:
            # 함수 정의 없이 onClick만 있는 경우 (이벤트 없이 로컬 동작)
            # raw_code 정보가 없으므로 submission 없는 항목으로 기록
            pass

    return {
        'file_path':      file_path,
        'file_name':      file_name,
        'screen_title':   screen_title,
        'screen_type':    screen_type,
        'submissions':    submissions,
        'data_lists':     data_lists,
        'components':     components,
        'event_handlers': event_handlers,
        'event_flows':    event_flows,
    }


def parse_websquare_screens(file_paths: list[str]) -> list[dict]:
    """여러 WebSquare XML 파일의 화면 구조를 분석합니다."""
    screens: list[dict] = []
    for fp in file_paths:
        try:
            info = parse_websquare_screen(fp)
            if info is not None:
                screens.append(info)
        except Exception:
            pass
    return screens
