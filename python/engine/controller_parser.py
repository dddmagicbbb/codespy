"""Spring MVC Controller 파서: @RequestMapping 계열 어노테이션 + 서비스 호출 추출."""

from __future__ import annotations

import re
from dataclasses import dataclass, field


# ── 데이터 모델 ──────────────────────────────────────────────────────────────────

@dataclass
class ControllerMethod:
    class_name: str
    method_name: str
    url_pattern: str          # e.g. "/user/list"
    http_methods: list[str]   # ['GET'] / ['POST'] / ['GET', 'POST']
    service_calls: list[tuple[str, str]]  # [(beanName, methodName), ...]
    source_file: str
    line_no: int = 0

    def to_dict(self) -> dict:
        return {
            'class_name': self.class_name,
            'method_name': self.method_name,
            'url_pattern': self.url_pattern,
            'http_methods': self.http_methods,
            'service_calls': [{'bean': b, 'method': m} for b, m in self.service_calls],
            'source_file': self.source_file,
            'line_no': self.line_no,
        }


@dataclass
class ControllerResult:
    source_file: str
    class_name: str
    base_url: str                           # 클래스 레벨 @RequestMapping 값
    methods: list[ControllerMethod] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            'source_file': self.source_file,
            'class_name': self.class_name,
            'base_url': self.base_url,
            'methods': [m.to_dict() for m in self.methods],
        }


# ── 정규식 ────────────────────────────────────────────────────────────────────

# 서비스 호출: userService / userSvc / userBO / userDao / userMapper 등
_SVC_CALL_RE = re.compile(
    r'\b(\w+(?:Service|Svc|Dao|Manager|Repository|Mapper|BO|Bo|Helper|Impl|EgovMap))\s*\.\s*(\w+)\s*\(',
    re.IGNORECASE,
)

# 어노테이션에서 value/path 추출: value="/path"  or  "/path"  (첫 번째 문자열)
_ANN_VALUE_RE = re.compile(
    r'(?:value|path)\s*=\s*(?:\{["\']([^"\']+)["\']|["\']([^"\']+)["\'])'
    r'|["\']([^"\']+[^"\'])["\']',
    re.IGNORECASE,
)

# 어노테이션에서 method 추출: method = { RequestMethod.GET, RequestMethod.POST }
_ANN_METHOD_RE = re.compile(
    r'RequestMethod\.(\w+)',
    re.IGNORECASE,
)

_MAPPING_ANNOTATIONS = {
    'RequestMapping': None,
    'GetMapping': ['GET'],
    'PostMapping': ['POST'],
    'PutMapping': ['PUT'],
    'DeleteMapping': ['DELETE'],
    'PatchMapping': ['PATCH'],
}

_CONTROLLER_ANN_RE = re.compile(
    r'@(?:Controller|RestController)\b'
)

_SERVICE_ANN_DETECT_RE = re.compile(r'@Service\b', re.IGNORECASE)

_CLASS_NAME_RE = re.compile(
    r'(?:public\s+)?(?:abstract\s+)?class\s+(\w+)'
)

_MAPPING_ANN_RE = re.compile(
    r'@(RequestMapping|GetMapping|PostMapping|PutMapping|DeleteMapping|PatchMapping)'
    r'\s*(?:\(([^)]*)\))?'
)

_METHOD_SIG_RE = re.compile(
    r'(?:public|protected|private|static|\s)+[\w<>\[\],\s]+\s+(\w+)\s*\([^)]*\)',
)


# ── javalang 기반 파서 ────────────────────────────────────────────────────────

try:
    import javalang
    _JAVALANG_OK = True
except ImportError:
    _JAVALANG_OK = False


def _extract_annotation_value(ann_text: str) -> str:
    """어노테이션 괄호 내부 텍스트에서 URL 값을 추출합니다."""
    if not ann_text:
        return ''
    m = _ANN_VALUE_RE.search(ann_text)
    if not m:
        return ''
    return m.group(1) or m.group(2) or m.group(3) or ''


def _extract_annotation_methods(ann_text: str) -> list[str]:
    """어노테이션에서 HTTP 메서드 목록을 추출합니다."""
    return [m.group(1).upper() for m in _ANN_METHOD_RE.finditer(ann_text)]


def _join_url(base: str, path: str) -> str:
    """base URL과 메서드 경로를 합칩니다."""
    base = base.rstrip('/')
    path = path.lstrip('/')
    if not path:
        return base or '/'
    return f'{base}/{path}' if base else f'/{path}'


def _extract_service_calls(source_fragment: str) -> list[tuple[str, str]]:
    """소스 코드 조각에서 서비스 호출을 추출합니다."""
    seen: set[tuple[str, str]] = set()
    results = []
    for m in _SVC_CALL_RE.finditer(source_fragment):
        key = (m.group(1), m.group(2))
        if key not in seen:
            seen.add(key)
            results.append(key)
    return results


# ── regex 폴백 파서 ──────────────────────────────────────────────────────────────

def _parse_with_regex(source: str, file_path: str) -> ControllerResult | None:
    """javalang 파싱 실패 시 정규식으로 폴백."""
    lines = source.split('\n')

    if not _CONTROLLER_ANN_RE.search(source):
        return None

    # 클래스명 추출
    class_match = _CLASS_NAME_RE.search(source)
    if not class_match:
        return None
    class_name = class_match.group(1)

    # 클래스 레벨 @RequestMapping
    base_url = ''
    class_idx = source.find(f'class {class_name}')
    if class_idx > 0:
        preamble = source[:class_idx]
        for m in _MAPPING_ANN_RE.finditer(preamble):
            if m.group(1) == 'RequestMapping':
                base_url = _extract_annotation_value(m.group(2) or '')
                break

    result = ControllerResult(
        source_file=file_path,
        class_name=class_name,
        base_url=base_url,
    )

    # 중괄호 레벨을 추적하여 메서드 블록을 추출하기 위한 상태 머신
    i = 0
    current_ann: tuple[str, str] | None = None  # (ann_name, ann_args)

    for m in _MAPPING_ANN_RE.finditer(source):
        ann_name = m.group(1)
        ann_args = m.group(2) or ''
        ann_pos = m.end()

        # 어노테이션 다음의 메서드 시그니처 탐색 (최대 300자 앞)
        snippet = source[ann_pos:ann_pos + 400]
        sig_m = _METHOD_SIG_RE.search(snippet)
        if not sig_m:
            continue

        method_name = sig_m.group(1)
        line_no = source[:ann_pos].count('\n') + 1

        url_path = _extract_annotation_value(ann_args)
        http_methods = _MAPPING_ANNOTATIONS.get(ann_name) or _extract_annotation_methods(ann_args) or ['GET', 'POST']

        full_url = _join_url(base_url, url_path)

        # 메서드 본문 추출 (중괄호 매칭)
        body_start = source.find('{', ann_pos + sig_m.end())
        body = ''
        if body_start >= 0:
            depth = 0
            for ci, ch in enumerate(source[body_start:], body_start):
                if ch == '{':
                    depth += 1
                elif ch == '}':
                    depth -= 1
                    if depth == 0:
                        body = source[body_start:ci + 1]
                        break

        svc_calls = _extract_service_calls(body)

        result.methods.append(ControllerMethod(
            class_name=class_name,
            method_name=method_name,
            url_pattern=full_url,
            http_methods=http_methods,
            service_calls=svc_calls,
            source_file=file_path,
            line_no=line_no,
        ))

    return result if result.methods else None


# ── javalang 기반 파서 ────────────────────────────────────────────────────────

def _get_annotation_value(annotation) -> str:
    """javalang Annotation 노드에서 URL 값 추출."""
    if not annotation.element:
        return ''
    elem = annotation.element
    # @GetMapping("/path") → element is Literal
    if hasattr(elem, 'value'):
        return elem.value.strip('"\'')
    # @RequestMapping(value="/path") → element is list of MemberValuePair
    if isinstance(elem, list):
        for pair in elem:
            if getattr(pair, 'name', '') in ('value', 'path') and pair.value:
                val = pair.value
                if hasattr(val, 'value'):
                    return val.value.strip('"\'')
                # ArrayInitializer → 첫 번째 값만 사용
                if hasattr(val, 'values') and val.values:
                    first = val.values[0]
                    if hasattr(first, 'value'):
                        return first.value.strip('"\'')
    return ''


def _get_annotation_methods(annotation) -> list[str]:
    """javalang Annotation 노드에서 RequestMethod 목록 추출."""
    if not annotation.element:
        return []
    elem = annotation.element
    if not isinstance(elem, list):
        return []
    for pair in elem:
        if getattr(pair, 'name', '') == 'method':
            val = pair.value
            # RequestMethod.GET → MemberReference(qualifier='RequestMethod', member='GET')
            members = []
            if hasattr(val, 'values'):  # ArrayInitializer
                for v in val.values:
                    if hasattr(v, 'member'):
                        members.append(v.member.upper())
            elif hasattr(val, 'member'):
                members.append(val.member.upper())
            return members
    return []


def _parse_with_javalang(source: str, file_path: str) -> ControllerResult | None:
    """javalang AST로 Controller를 파싱합니다."""
    try:
        tree = javalang.parse.parse(source)
    except Exception:
        return _parse_with_regex(source, file_path)

    for type_decl in tree.types:
        ann_names = [a.name for a in (getattr(type_decl, 'annotations', []) or [])]
        if not any(n in ('Controller', 'RestController') for n in ann_names):
            continue

        class_name = type_decl.name

        # 클래스 레벨 @RequestMapping
        base_url = ''
        for ann in (getattr(type_decl, 'annotations', []) or []):
            if ann.name == 'RequestMapping':
                base_url = _get_annotation_value(ann)
                break

        result = ControllerResult(
            source_file=file_path,
            class_name=class_name,
            base_url=base_url,
        )

        for method in (getattr(type_decl, 'methods', []) or []):
            method_anns = getattr(method, 'annotations', []) or []
            mapping_ann = next(
                (a for a in method_anns if a.name in _MAPPING_ANNOTATIONS),
                None,
            )
            if not mapping_ann:
                continue

            url_path = _get_annotation_value(mapping_ann)
            default_methods = _MAPPING_ANNOTATIONS.get(mapping_ann.name)
            if default_methods is None:
                http_methods = _get_annotation_methods(mapping_ann) or ['GET', 'POST']
            else:
                http_methods = default_methods

            full_url = _join_url(base_url, url_path)

            # 메서드 본문에서 서비스 호출 추출 (소스 텍스트 기반)
            # javalang은 메서드 위치 정보를 제공하므로 소스에서 직접 추출
            line_no = method.position.line if method.position else 0
            body_snippet = _get_method_source(source, line_no)
            svc_calls = _extract_service_calls(body_snippet)

            result.methods.append(ControllerMethod(
                class_name=class_name,
                method_name=method.name,
                url_pattern=full_url,
                http_methods=http_methods,
                service_calls=svc_calls,
                source_file=file_path,
                line_no=line_no,
            ))

        if result.methods:
            return result

    return None


def _get_method_source(source: str, start_line: int) -> str:
    """start_line부터 메서드 본문(중괄호 블록)을 추출합니다."""
    lines = source.split('\n')
    if start_line <= 0 or start_line > len(lines):
        return ''
    snippet = '\n'.join(lines[max(0, start_line - 1):start_line + 100])
    brace = snippet.find('{')
    if brace < 0:
        return snippet
    depth = 0
    for i, ch in enumerate(snippet[brace:], brace):
        if ch == '{':
            depth += 1
        elif ch == '}':
            depth -= 1
            if depth == 0:
                return snippet[brace:i + 1]
    return snippet[brace:]


# ── 공개 API ─────────────────────────────────────────────────────────────────

def parse_controller_file(file_path: str) -> ControllerResult | None:
    """단일 Java 파일을 파싱하여 Controller 정보를 반환합니다. Controller가 아니면 None."""
    from .utils import read_file_safe

    source = read_file_safe(file_path)

    # 빠른 사전 필터: @Controller / @RestController 어노테이션 없으면 스킵
    if not _CONTROLLER_ANN_RE.search(source):
        return None

    if _JAVALANG_OK:
        return _parse_with_javalang(source, file_path)
    return _parse_with_regex(source, file_path)


def parse_controller_files(file_paths: list[str]) -> list[ControllerResult]:
    """여러 Java 파일을 일괄 파싱하여 Controller 목록을 반환합니다."""
    results = []
    for fp in file_paths:
        try:
            r = parse_controller_file(fp)
            if r:
                results.append(r)
        except Exception:
            continue
    return results


def parse_service_impl_file(
    file_path: str,
) -> dict[str, dict[str, list[tuple[str, str]]]]:
    """@Service 클래스에서 메서드별 Mapper/DAO 호출을 추출합니다.

    반환: {class_name_lower: {method_name: [(mapper_bean, mapper_method)]}}
    예시: {'empserviceimpl': {'getAllEmps': [('empMapper', 'findAllEmps')]}}
    """
    from .utils import read_file_safe

    source = read_file_safe(file_path)

    if not _SERVICE_ANN_DETECT_RE.search(source):
        return {}

    class_m = _CLASS_NAME_RE.search(source)
    if not class_m:
        return {}
    class_name = class_m.group(1)

    method_map: dict[str, list[tuple[str, str]]] = {}

    for m in _METHOD_SIG_RE.finditer(source):
        method_name = m.group(1)
        if method_name in ('if', 'while', 'for', 'switch', 'catch',
                           'class', 'interface', 'enum', 'new', 'return'):
            continue

        # 메서드 본문 추출 (여는 { 부터 대응 } 까지)
        brace_pos = source.find('{', m.end(), m.end() + 200)
        if brace_pos < 0:
            continue

        depth = 0
        body_end = brace_pos
        for ci, ch in enumerate(source[brace_pos:], brace_pos):
            if ch == '{':
                depth += 1
            elif ch == '}':
                depth -= 1
                if depth == 0:
                    body_end = ci + 1
                    break

        body = source[brace_pos:body_end]

        calls: list[tuple[str, str]] = []
        seen: set[tuple[str, str]] = set()
        for call_m in _SVC_CALL_RE.finditer(body):
            key = (call_m.group(1), call_m.group(2))
            if key not in seen:
                seen.add(key)
                calls.append(key)

        if calls:
            method_map[method_name] = calls

    if not method_map:
        return {}

    return {class_name.lower(): method_map}


def parse_service_impl_files(
    file_paths: list[str],
) -> dict[str, dict[str, list[tuple[str, str]]]]:
    """여러 Java 파일을 검사하여 @Service 클래스 메서드별 매퍼 호출 맵을 반환합니다."""
    merged: dict[str, dict[str, list[tuple[str, str]]]] = {}
    for fp in file_paths:
        try:
            result = parse_service_impl_file(fp)
            merged.update(result)
        except Exception:
            pass
    return merged
