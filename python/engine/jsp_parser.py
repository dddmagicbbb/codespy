"""JSP 파일에서 URL 참조(form action, AJAX, href, JS 네비게이션 등)를 추출합니다."""

from __future__ import annotations

import re
from typing import NamedTuple


class JspUrlResult(NamedTuple):
    file_path: str
    url: str
    source_type: str  # 'FORM_ACTION' | 'AJAX' | 'FETCH' | 'JSTL_URL' | 'HREF' | 'JS_NAV'
    http_method: str  # 'GET' | 'POST' | 'PUT' | 'DELETE' | 'UNKNOWN'
    line_no: int


# ── 정규식 패턴 ─────────────────────────────────────────────────────────────────

# <form action="/path" method="post">
_FORM_RE = re.compile(
    r'<form\b[^>]*\baction=["\']([^"\'>\s]+)["\'][^>]*(?:\bmethod=["\'](\w+)["\'])?[^>]*>',
    re.IGNORECASE,
)
_FORM_METHOD_RE = re.compile(r'\bmethod=["\'](\w+)["\']', re.IGNORECASE)

# $.ajax({ url: '/path', type: 'POST' })
_AJAX_OBJ_RE = re.compile(
    r'\$\.ajax\s*\(\s*\{[^}]*?\burl\s*:\s*["\']([^"\']+)["\'][^}]*\}',
    re.IGNORECASE | re.DOTALL,
)
_AJAX_TYPE_RE = re.compile(r'\btype\s*:\s*["\'](\w+)["\']', re.IGNORECASE)

# $.get('/path', ...) / $.post('/path', ...)
_AJAX_CALL_RE = re.compile(
    r'\$\.(get|post|put|delete)\s*\(\s*["\']([^"\']+)["\']',
    re.IGNORECASE,
)

# fetch('/path', { method: 'POST' })
_FETCH_RE = re.compile(
    r'\bfetch\s*\(\s*["\']([^"\']+)["\'](?:\s*,\s*\{[^}]*?\bmethod\s*:\s*["\'](\w+)["\'])?',
    re.IGNORECASE | re.DOTALL,
)

# <c:url value="/path"/> or <spring:url value="/path"/>
_JSTL_RE = re.compile(
    r'<(?:c|spring):url\b[^>]*\bvalue=["\']([^"\'>\s]+)["\']',
    re.IGNORECASE,
)

# href="/path" (skip anchors like '#', 'javascript:', 'mailto:')
_HREF_RE = re.compile(
    r'\bhref=["\']([^"\'>\s#]+)["\']',
    re.IGNORECASE,
)

# location.href = '/path'  /  window.location = '/path'  /  location.replace('/path')
_JS_NAV_RE = re.compile(
    r'(?:location\.href|window\.location(?:\.href)?|location\.replace\s*\()\s*[=\(]\s*["\']([^"\']+)["\']',
    re.IGNORECASE,
)

# URL로 볼 수 없는 패턴 필터
_SKIP_URL_RE = re.compile(
    r'^(?:javascript:|mailto:|#|https?://|ftp://|\s*$)',
    re.IGNORECASE,
)


def _norm_method(raw: str | None) -> str:
    if not raw:
        return 'UNKNOWN'
    return raw.upper()


def _is_valid_url(url: str) -> bool:
    return bool(url) and not _SKIP_URL_RE.match(url)


def _line_of(text: str, pos: int) -> int:
    return text[:pos].count('\n') + 1


def parse_jsp(file_path: str, source: str) -> list[JspUrlResult]:
    results: list[JspUrlResult] = []

    # ── FORM action ────────────────────────────────────────────────────────────
    for m in _FORM_RE.finditer(source):
        url = m.group(1)
        if not _is_valid_url(url):
            continue
        # method는 action과 별도 속성일 수도 있어 전체 태그 텍스트에서 다시 탐색
        tag_text = m.group(0)
        method_m = _FORM_METHOD_RE.search(tag_text)
        method = _norm_method(method_m.group(1) if method_m else 'GET')
        results.append(JspUrlResult(file_path, url, 'FORM_ACTION', method, _line_of(source, m.start())))

    # ── $.ajax({ url: ... }) ───────────────────────────────────────────────────
    for m in _AJAX_OBJ_RE.finditer(source):
        url = m.group(1)
        if not _is_valid_url(url):
            continue
        block = m.group(0)
        type_m = _AJAX_TYPE_RE.search(block)
        method = _norm_method(type_m.group(1) if type_m else None)
        results.append(JspUrlResult(file_path, url, 'AJAX', method, _line_of(source, m.start())))

    # ── $.get / $.post / $.put / $.delete ─────────────────────────────────────
    for m in _AJAX_CALL_RE.finditer(source):
        method = m.group(1).upper()
        url = m.group(2)
        if not _is_valid_url(url):
            continue
        results.append(JspUrlResult(file_path, url, 'AJAX', method, _line_of(source, m.start())))

    # ── fetch() ───────────────────────────────────────────────────────────────
    for m in _FETCH_RE.finditer(source):
        url = m.group(1)
        if not _is_valid_url(url):
            continue
        method = _norm_method(m.group(2) if m.lastindex >= 2 else None)
        results.append(JspUrlResult(file_path, url, 'FETCH', method, _line_of(source, m.start())))

    # ── <c:url> / <spring:url> ────────────────────────────────────────────────
    for m in _JSTL_RE.finditer(source):
        url = m.group(1)
        if not _is_valid_url(url):
            continue
        results.append(JspUrlResult(file_path, url, 'JSTL_URL', 'GET', _line_of(source, m.start())))

    # ── href ──────────────────────────────────────────────────────────────────
    for m in _HREF_RE.finditer(source):
        url = m.group(1)
        if not _is_valid_url(url):
            continue
        results.append(JspUrlResult(file_path, url, 'HREF', 'GET', _line_of(source, m.start())))

    # ── JS 네비게이션 ──────────────────────────────────────────────────────────
    for m in _JS_NAV_RE.finditer(source):
        url = m.group(1)
        if not _is_valid_url(url):
            continue
        results.append(JspUrlResult(file_path, url, 'JS_NAV', 'GET', _line_of(source, m.start())))

    return results


def parse_jsp_files(file_paths: list[str]) -> list[JspUrlResult]:
    """여러 JSP 파일을 일괄 파싱합니다."""
    from .utils import read_file_safe

    all_results: list[JspUrlResult] = []
    for file_path in file_paths:
        try:
            source = read_file_safe(file_path)
            all_results.extend(parse_jsp(file_path, source))
        except Exception:
            continue
    return all_results
